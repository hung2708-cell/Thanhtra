/* ==========================================================================
   HỆ THỐNG LƯU TRỮ FIREBASE ĐỊNH SẴN & SAO LƯU DỮ LIỆU AN TOÀN
   Thanh tra tỉnh Cao Bằng — Hệ thống quản lý văn bản, nhân sự
   ========================================================================== */

(function (window) {
  'use strict';

  const STORAGE_DATA_KEY = 'ttcb_app_data_2026_v4';
  const PREV_STORAGE_DATA_KEY = 'ttcb_app_data_2026_v3';
  const STORAGE_FB_CFG_KEY = 'ttcb_firebase_config_v3';
  const STORAGE_SNAPSHOTS_KEY = 'ttcb_data_snapshots_v3';

  /**
   * Cấu hình Firebase mặc định tích hợp sẵn của hệ thống.
   * Khi điền thông số máy chủ Firebase tại đây (hoặc lưu một lần trên giao diện Quản trị),
   * mọi thiết bị truy cập sẽ tự động kết nối và đồng bộ thời gian thực ngay khi mở ứng dụng.
   */
  const PRECONFIGURED_FIREBASE_CONFIG = {
    apiKey: 'AIzaSyDUfFJ2YmQ6-Ckc8dTjYfNFpB7I1MQK0bA',
    authDomain: 'tttt-174f6.firebaseapp.com',
    databaseURL: 'https://tttt-174f6-default-rtdb.asia-southeast1.firebasedatabase.app',
    projectId: 'tttt-174f6',
    storageBucket: 'tttt-174f6.firebasestorage.app',
    messagingSenderId: '968995319651',
    appId: '1:968995319651:web:1241107c53d755cd6aed56'
  };

  let firebaseApp = null;
  let rtdbRef = null;
  let firestoreDocRef = null;
  let firestoreUnsub = null;
  let activeEngine = 'offline'; // 'offline' | 'rtdb' | 'firestore'
  let isApplyingRemote = false;
  let onRemoteUpdateCb = null;
  let onSyncStatusCb = null;
  let lastSyncTime = null;

  function hasLiveFirebaseCredentials(cfg) {
    return !!(cfg && cfg.apiKey && String(cfg.apiKey).trim().length > 10 && (cfg.databaseURL || cfg.projectId));
  }

  /**
   * Trích xuất thông minh đối tượng firebaseConfig từ JSON hoặc đoạn mã JS
   */
  function parseFirebaseConfigInput(rawText) {
    if (!rawText || !rawText.trim()) return null;
    const text = rawText.trim();

    try {
      const parsed = JSON.parse(text);
      if (parsed && (parsed.apiKey || parsed.projectId || parsed.databaseURL)) {
        return parsed;
      }
    } catch (_) {}

    const braceMatch = text.match(/\{[\s\S]*\}/);
    const body = braceMatch ? braceMatch[0] : text;

    const allowedKeys = [
      'apiKey',
      'authDomain',
      'databaseURL',
      'projectId',
      'storageBucket',
      'messagingSenderId',
      'appId',
      'measurementId'
    ];

    const result = {};
    allowedKeys.forEach(function (key) {
      const regex = new RegExp('["\']?' + key + '["\']?\\s*:\\s*["\']([^"\']+)["\']');
      const m = body.match(regex);
      if (m && m[1]) {
        result[key] = m[1].trim();
      }
    });

    if (!result.apiKey && !result.projectId && !result.databaseURL) {
      return null;
    }
    return result;
  }

  function loadLocalData(defaultDataFactory) {
    const fresh = defaultDataFactory();
    try {
      const raw = window.localStorage.getItem(STORAGE_DATA_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.documents) && Array.isArray(parsed.users)) {
          // Tự động bổ sung bảng Công việc (tasks) nếu phiên lưu trữ cũ chưa có
          if (!Array.isArray(parsed.tasks)) {
            parsed.tasks = fresh.tasks || [];
          }
          // Chuẩn hóa tài khoản Admin không ghi tên cá nhân
          parsed.users.forEach(function (u) {
            if (u.role === 'admin') {
              u.fullName = 'Admin';
              u.title = '';
              u.shortNames = [];
            }
          });
          saveLocalOnly(parsed);
          return parsed;
        }
      }
      // Kế thừa tài khoản & phòng ban người dùng vừa tạo ở phiên v3 (nếu có) khi nạp 2 sổ thực tế NV.IV
      const prevRaw = window.localStorage.getItem(PREV_STORAGE_DATA_KEY);
      if (prevRaw) {
        const prev = JSON.parse(prevRaw);
        if (prev && Array.isArray(prev.users) && prev.users.length > 0) {
          fresh.users = prev.users;
        }
        if (prev && Array.isArray(prev.departments) && prev.departments.length > 0) {
          fresh.departments = prev.departments;
        }
        if (prev && Array.isArray(prev.leaves) && prev.leaves.length > 0) {
          fresh.leaves = prev.leaves;
        }
        if (prev && Array.isArray(prev.messages) && prev.messages.length > 0) {
          fresh.messages = prev.messages;
        }
      }
    } catch (e) {
      console.warn('Không thể đọc dữ liệu cục bộ, sử dụng dữ liệu khởi tạo:', e);
    }
    saveLocalOnly(fresh);
    return fresh;
  }

  function saveLocalOnly(stateObj) {
    try {
      const payload = Object.assign({}, stateObj, {
        updatedAt: Date.now()
      });
      window.localStorage.setItem(STORAGE_DATA_KEY, JSON.stringify(payload));
    } catch (e) {
      console.error('Lỗi lưu trữ cục bộ:', e);
    }
  }

  /* ================= QUẢN LÝ ĐIỂM SAO LƯU NHANH (SNAPSHOTS) ================= */
  function getSnapshots() {
    try {
      const raw = window.localStorage.getItem(STORAGE_SNAPSHOTS_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function createSnapshot(label, stateObj) {
    try {
      const list = getSnapshots();
      const now = new Date();
      const timeStr =
        String(now.getDate()).padStart(2, '0') +
        '/' +
        String(now.getMonth() + 1).padStart(2, '0') +
        '/' +
        now.getFullYear() +
        ' ' +
        String(now.getHours()).padStart(2, '0') +
        ':' +
        String(now.getMinutes()).padStart(2, '0');

      const entry = {
        id: 'snap_' + Date.now(),
        label: label || 'Bản sao lưu hệ thống',
        createdAt: timeStr,
        counts: {
          docs: (stateObj.documents || []).length,
          tasks: (stateObj.tasks || []).length,
          leaves: (stateObj.leaves || []).length,
          users: (stateObj.users || []).length
        },
        data: JSON.parse(JSON.stringify(stateObj))
      };

      list.unshift(entry);
      // Giữ tối đa 8 bản sao lưu gần nhất trên trình duyệt để tối ưu dung lượng
      const trimmed = list.slice(0, 8);
      window.localStorage.setItem(STORAGE_SNAPSHOTS_KEY, JSON.stringify(trimmed));
      return { ok: true, entry: entry };
    } catch (e) {
      return { ok: false, message: e.message };
    }
  }

  function deleteSnapshot(snapId) {
    const list = getSnapshots().filter(function (s) { return s.id !== snapId; });
    window.localStorage.setItem(STORAGE_SNAPSHOTS_KEY, JSON.stringify(list));
  }

  function getSavedFirebaseMeta() {
    try {
      const raw = window.localStorage.getItem(STORAGE_FB_CFG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.enabled && parsed.config && hasLiveFirebaseCredentials(parsed.config)) {
          return parsed;
        }
      }
    } catch (_) {}
    if (hasLiveFirebaseCredentials(PRECONFIGURED_FIREBASE_CONFIG)) {
      return {
        enabled: true,
        mode: 'rtdb',
        config: Object.assign({}, PRECONFIGURED_FIREBASE_CONFIG)
      };
    }
    return null;
  }

  function getPreconfiguredTemplate() {
    return Object.assign({}, PRECONFIGURED_FIREBASE_CONFIG);
  }

  function saveFirebaseMeta(meta) {
    if (!meta) {
      window.localStorage.removeItem(STORAGE_FB_CFG_KEY);
    } else {
      window.localStorage.setItem(STORAGE_FB_CFG_KEY, JSON.stringify(meta));
    }
  }

  function notifyStatus(status, detail) {
    if (typeof onSyncStatusCb === 'function') {
      onSyncStatusCb({
        engine: activeEngine,
        status: status,
        detail: detail || '',
        lastSyncTime: lastSyncTime
      });
    }
  }

  function disconnectFirebase() {
    try {
      if (rtdbRef) {
        rtdbRef.off();
        rtdbRef = null;
      }
      if (typeof firestoreUnsub === 'function') {
        firestoreUnsub();
        firestoreUnsub = null;
      }
      firestoreDocRef = null;
      if (firebaseApp && typeof firebaseApp.delete === 'function') {
        firebaseApp.delete().catch(function () {});
      }
    } catch (_) {}
    firebaseApp = null;
    activeEngine = 'offline';
    notifyStatus('offline', 'Lưu trữ tự động trên thiết bị (Sẵn sàng đồng bộ Firebase)');
  }

  function connectFirebase(configObj, preferredMode, currentStateGetter) {
    disconnectFirebase();

    if (!window.firebase) {
      notifyStatus('error', 'Không tải được Firebase SDK (kiểm tra mạng). Dữ liệu vẫn được lưu tự động trên máy.');
      return { ok: false, message: 'Chưa kết nối mạng tới máy chủ Firebase. Dữ liệu vẫn lưu an toàn trên thiết bị.' };
    }

    if (!configObj || (!configObj.apiKey && !configObj.databaseURL && !configObj.projectId)) {
      notifyStatus('error', 'Thông số Firebase chưa đầy đủ apiKey / databaseURL.');
      return { ok: false, message: 'Thông số kết nối Firebase chưa hợp lệ.' };
    }

    try {
      notifyStatus('connecting', 'Đang kết nối máy chủ Firebase...');
      const appName = 'ttcb_app_' + Date.now();
      firebaseApp = window.firebase.initializeApp(configObj, appName);

      let mode = preferredMode || 'auto';
      if (mode === 'auto') {
        mode = configObj.databaseURL ? 'rtdb' : 'firestore';
      }

      if (mode === 'rtdb' && configObj.databaseURL && window.firebase.database) {
        activeEngine = 'rtdb';
        const db = firebaseApp.database();
        rtdbRef = db.ref('ttcb_caobang_2026/shared_state');

        rtdbRef.on(
          'value',
          function (snapshot) {
            const remoteVal = snapshot.val();
            lastSyncTime = new Date().toLocaleTimeString('vi-VN');
            if (remoteVal && (remoteVal.users || remoteVal.departments || remoteVal.updatedAt)) {
              isApplyingRemote = true;
              const normalized = normalizeStateArrays(remoteVal);
              saveLocalOnly(normalized);
              if (typeof onRemoteUpdateCb === 'function') {
                onRemoteUpdateCb(normalized);
              }
              isApplyingRemote = false;
              notifyStatus('online', 'Đã đồng bộ Firebase Realtime Database lúc ' + lastSyncTime);
            } else {
              const cur = typeof currentStateGetter === 'function' ? currentStateGetter() : null;
              if (cur) {
                pushToCloud(cur);
              }
              notifyStatus('online', 'Đã khởi tạo dữ liệu lên Firebase Realtime Database');
            }
          },
          function (err) {
            notifyStatus('error', 'Lỗi quyền truy cập Realtime DB: ' + (err && err.message ? err.message : 'Kiểm tra Rules'));
          }
        );

        return { ok: true, engine: 'rtdb', message: 'Đã kết nối đồng bộ thời gian thực Firebase Realtime Database!' };
      } else if (window.firebase.firestore && configObj.projectId) {
        activeEngine = 'firestore';
        const fs = firebaseApp.firestore();
        firestoreDocRef = fs.collection('ttcb_caobang_2026').doc('shared_state');

        firestoreUnsub = firestoreDocRef.onSnapshot(
          function (docSnap) {
            lastSyncTime = new Date().toLocaleTimeString('vi-VN');
            if (docSnap.exists) {
              const remoteVal = docSnap.data();
              if (remoteVal && (remoteVal.users || remoteVal.departments || remoteVal.updatedAt)) {
                isApplyingRemote = true;
                const normalized = normalizeStateArrays(remoteVal);
                saveLocalOnly(normalized);
                if (typeof onRemoteUpdateCb === 'function') {
                  onRemoteUpdateCb(normalized);
                }
                isApplyingRemote = false;
                notifyStatus('online', 'Đã đồng bộ Firebase Firestore lúc ' + lastSyncTime);
              }
            } else {
              const cur = typeof currentStateGetter === 'function' ? currentStateGetter() : null;
              if (cur) {
                pushToCloud(cur);
              }
              notifyStatus('online', 'Đã khởi tạo dữ liệu lên Firebase Firestore');
            }
          },
          function (err) {
            notifyStatus('error', 'Lỗi Firestore: ' + (err && err.message ? err.message : 'Kiểm tra Rules'));
          }
        );

        return { ok: true, engine: 'firestore', message: 'Đã kết nối đồng bộ thời gian thực Firebase Firestore!' };
      } else {
        activeEngine = 'offline';
        notifyStatus('error', 'Thiếu databaseURL hoặc projectId trong cấu hình Firebase.');
        return { ok: false, message: 'Vui lòng điền databaseURL hoặc projectId hợp lệ.' };
      }
    } catch (err) {
      activeEngine = 'offline';
      notifyStatus('error', 'Không thể khởi tạo Firebase: ' + err.message);
      return { ok: false, message: 'Lỗi khởi tạo Firebase: ' + err.message };
    }
  }

  function normalizeStateArrays(raw) {
    const toArr = function (v) {
      if (Array.isArray(v)) return v;
      if (v && typeof v === 'object') return Object.values(v);
      return [];
    };
    return {
      departments: toArr(raw.departments),
      users: toArr(raw.users).map(function (u) {
        return Object.assign({}, u, {
          shortNames: toArr(u.shortNames)
        });
      }),
      documents: toArr(raw.documents),
      tasks: toArr(raw.tasks),
      leaves: toArr(raw.leaves),
      messages: toArr(raw.messages),
      updatedAt: raw.updatedAt || Date.now()
    };
  }

  function pushToCloud(stateObj) {
    if (isApplyingRemote) return Promise.resolve(false);
    const payload = {
      departments: stateObj.departments || [],
      users: stateObj.users || [],
      documents: stateObj.documents || [],
      tasks: stateObj.tasks || [],
      leaves: stateObj.leaves || [],
      messages: stateObj.messages || [],
      updatedAt: Date.now()
    };

    if (activeEngine === 'rtdb' && rtdbRef) {
      return rtdbRef
        .set(payload)
        .then(function () {
          lastSyncTime = new Date().toLocaleTimeString('vi-VN');
          notifyStatus('online', 'Firebase Realtime • Đã lưu ' + lastSyncTime);
          return true;
        })
        .catch(function (err) {
          notifyStatus('error', 'Lỗi ghi Firebase: ' + err.message);
          return false;
        });
    }

    if (activeEngine === 'firestore' && firestoreDocRef) {
      return firestoreDocRef
        .set(payload)
        .then(function () {
          lastSyncTime = new Date().toLocaleTimeString('vi-VN');
          notifyStatus('online', 'Firebase Firestore • Đã lưu ' + lastSyncTime);
          return true;
        })
        .catch(function (err) {
          notifyStatus('error', 'Lỗi ghi Firestore: ' + err.message);
          return false;
        });
    }

    return Promise.resolve(false);
  }

  function persistState(stateObj) {
    saveLocalOnly(stateObj);
    return pushToCloud(stateObj);
  }

  function initSyncListeners(callbacks) {
    onRemoteUpdateCb = callbacks.onRemoteUpdate || null;
    onSyncStatusCb = callbacks.onSyncStatus || null;

    window.addEventListener('storage', function (e) {
      if (e.key === STORAGE_DATA_KEY && e.newValue && activeEngine === 'offline') {
        try {
          const parsed = JSON.parse(e.newValue);
          if (parsed && typeof onRemoteUpdateCb === 'function') {
            onRemoteUpdateCb(parsed);
          }
        } catch (_) {}
      }
    });

    const savedMeta = getSavedFirebaseMeta();
    if (savedMeta && savedMeta.enabled && savedMeta.config && hasLiveFirebaseCredentials(savedMeta.config)) {
      connectFirebase(savedMeta.config, savedMeta.mode || 'auto', callbacks.getCurrentState);
    } else {
      notifyStatus('offline', 'Đang lưu trữ tự động trên thiết bị (Sẵn sàng kết nối Firebase Cloud)');
    }
  }

  window.TTCB_SYNC = {
    STORAGE_DATA_KEY: STORAGE_DATA_KEY,
    parseFirebaseConfigInput: parseFirebaseConfigInput,
    getPreconfiguredTemplate: getPreconfiguredTemplate,
    loadLocalData: loadLocalData,
    persistState: persistState,
    pushToCloud: pushToCloud,
    connectFirebase: connectFirebase,
    disconnectFirebase: disconnectFirebase,
    getSavedFirebaseMeta: getSavedFirebaseMeta,
    saveFirebaseMeta: saveFirebaseMeta,
    getSnapshots: getSnapshots,
    createSnapshot: createSnapshot,
    deleteSnapshot: deleteSnapshot,
    initSyncListeners: initSyncListeners,
    getActiveEngine: function () {
      return activeEngine;
    }
  };
})(window);
