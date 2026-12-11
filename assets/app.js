/* ==========================================================================
   ỨNG DỤNG QUẢN LÝ VĂN BẢN, CÔNG VIỆC, LỊCH NGHỈ PHÉP & CHAT NỘI BỘ
   THANH TRA TỈNH CAO BẰNG - PHÒNG NGHIỆP VỤ IV (SPA CONTROLLER)
   ========================================================================== */

(function (window, document) {
  'use strict';

  const SEED = window.TTCB_SEED;
  const SYNC = window.TTCB_SYNC;
  const SESSION_KEY = 'ttcb_session_v3';
  const CHAT_READ_KEY = 'ttcb_chat_read_v3';

  // Tham chiếu ngày hôm nay (theo đồng hồ thiết bị, fallback 2026-12-10)
  function getTodayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }

  function formatDateVN(iso) {
    if (!iso) return '—';
    const parts = String(iso).split('-');
    if (parts.length !== 3) return iso;
    return parts[2] + '/' + parts[1] + '/' + parts[0];
  }

  function nowDateTimeVN() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    return y + '-' + m + '-' + d + ' ' + hh + ':' + mm;
  }

  function esc(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getInitials(fullName) {
    if (!fullName) return 'CB';
    const clean = fullName.replace(/^Đ\/c\s+/i, '').trim();
    const words = clean.split(/\s+/);
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0][0] + words[words.length - 1][0]).toUpperCase();
  }

  // Khởi tạo State toàn cục
  let db = SYNC.loadLocalData(function () {
    return {
      departments: JSON.parse(JSON.stringify(SEED.INITIAL_DEPARTMENTS)),
      users: JSON.parse(JSON.stringify(SEED.INITIAL_USERS)),
      documents: JSON.parse(JSON.stringify(SEED.INITIAL_DOCUMENTS)),
      tasks: JSON.parse(JSON.stringify(SEED.INITIAL_TASKS || [])),
      leaves: JSON.parse(JSON.stringify(SEED.INITIAL_LEAVES)),
      messages: JSON.parse(JSON.stringify(SEED.INITIAL_MESSAGES))
    };
  });

  const todayInit = new Date();
  const ui = {
    currentUser: null,
    activeTab: 'dashboard', // 'dashboard' | 'documents' | 'tasks' | 'leaves' | 'chat' | 'staff' | 'cloud' | 'profile'
    scopeDeptId: 'NV.IV',   // Admin có thể chọn 'ALL' hoặc mã phòng; các vai trò khác cố định theo phòng mình
    docBookFilter: 'all',   // 'all' | 'tham_muu' | 'van_ban_di'
    docKpiFilter: 'all',    // 'all' | 'todo' | 'doing' | 'done' | 'overdue'
    docTypeFilter: 'all',
    docDrafterFilter: 'all',
    docSearch: '',
    docPageLimit: 30,
    taskViewMode: 'list',   // 'list' | 'kanban'
    taskKpiFilter: 'all',   // 'all' | 'todo' | 'doing' | 'done' | 'overdue'
    taskCategoryFilter: 'all',
    taskAssigneeFilter: 'all',
    taskSearch: '',
    staffDeptFilter: 'ALL',
    staffSearch: '',
    periodMode: 'all', // 'all' | 'month' | 'quarter' | 'year' | 'custom'
    periodMonth: (todayInit.getMonth() + 1) || 12,
    periodQuarter: 'Q4',
    periodYear: todayInit.getFullYear() || 2026,
    periodFrom: (todayInit.getFullYear() || 2026) + '-01-01',
    periodTo: getTodayISO(),
    onlyMyTasks: false,
    leaveYear: todayInit.getFullYear() || 2026,
    leaveMonth: (todayInit.getMonth() + 1) || 12, // 1..12
    leaveStatusFilter: 'all',
    chatRoomDeptId: 'NV.IV',
    chatAttachedDoc: null,
    chatSearch: '',
    syncInfo: {
      engine: 'offline',
      status: 'offline',
      detail: 'Đang lưu trữ tự động trên thiết bị'
    }
  };

  // Quản lý instance Chart.js để tránh rò rỉ bộ nhớ
  const charts = {
    statusPie: null,
    officerBar: null,
    monthlyStack: null
  };

  /* ========================================================================
     PHÂN QUYỀN & LIÊN KẾT TÊN NGẮN -> "Đ/c Họ tên – Chức danh"
     ======================================================================== */

  function isAdmin(user) {
    return !!(user && user.role === 'admin');
  }

  // Trưởng phòng hoặc Phó trưởng phòng được ủy quyền quản lý phòng của mình (hoặc Admin)
  function canManageDept(user, targetDeptId) {
    if (!user) return false;
    if (user.role === 'admin') return true;
    if (targetDeptId && targetDeptId !== 'ALL' && user.deptId !== targetDeptId) return false;
    if (user.role === 'dept_head' || user.title === 'Trưởng phòng') return true;
    if (user.title === 'Phó trưởng phòng' && user.isAuthorizedDeputy) return true;
    return false;
  }

  function isStrictDeptHeadOrAdmin(user, targetDeptId) {
    if (!user) return false;
    if (user.role === 'admin') return true;
    if (targetDeptId && targetDeptId !== 'ALL' && user.deptId !== targetDeptId) return false;
    return user.role === 'dept_head' || user.title === 'Trưởng phòng';
  }

  function getDeptName(deptId) {
    if (deptId === 'ALL') return 'Toàn cơ quan Thanh tra tỉnh';
    const d = db.departments.find(function (x) { return x.id === deptId; });
    return d ? d.name : deptId;
  }

  /**
   * Tự động đối chiếu "Tên ngắn" (VD: Tuấn Anh, My, Thủy, Hiếu, Duy, Hường, Hùng, Lượng)
   * hoặc userId với tài khoản cán bộ để trả về định dạng chuẩn: "Đ/c Họ tên – Chức danh"
   */
  function resolveOfficer(drafterRaw, deptId) {
    if (!drafterRaw) {
      return {
        matched: false,
        user: null,
        shortLabel: 'Chưa phân công',
        fullLabel: 'Chưa phân công',
        nameWithPrefix: 'Chưa phân công',
        title: ''
      };
    }

    const needle = String(drafterRaw).trim().toLowerCase();
    const needleNoPrefix = needle.replace(/^đ\/c\s+/i, '').trim();

    // Ưu tiên tìm trong cùng phòng trước, sau đó toàn cơ quan
    const candidates = db.users.slice().sort(function (a, b) {
      const aSame = a.deptId === deptId ? 0 : 1;
      const bSame = b.deptId === deptId ? 0 : 1;
      return aSame - bSame;
    });

    for (let i = 0; i < candidates.length; i++) {
      const u = candidates[i];
      if (u.role === 'admin') continue;
      if (u.id.toLowerCase() === needle || u.username.toLowerCase() === needle) {
        return formatOfficerResolved(u);
      }
      if (u.fullName.toLowerCase() === needleNoPrefix) {
        return formatOfficerResolved(u);
      }
      const shorts = Array.isArray(u.shortNames) ? u.shortNames : [];
      for (let j = 0; j < shorts.length; j++) {
        if (String(shorts[j]).trim().toLowerCase() === needleNoPrefix) {
          return formatOfficerResolved(u);
        }
      }
    }

    // Đối chiếu thông minh theo đuôi họ tên (VD: "Hoàng Tuấn Anh" khớp "Tuấn Anh", "Nguyễn Thu Thủy" khớp "Thủy")
    if (needleNoPrefix.length >= 2) {
      for (let k = 0; k < candidates.length; k++) {
        const u2 = candidates[k];
        if (u2.role === 'admin' || !u2.fullName) continue;
        const fullLow = u2.fullName.trim().toLowerCase();
        if (fullLow.slice(-(needleNoPrefix.length + 1)) === ' ' + needleNoPrefix) {
          return formatOfficerResolved(u2);
        }
      }
    }

    return {
      matched: false,
      user: null,
      shortLabel: drafterRaw,
      fullLabel: 'Đ/c ' + drafterRaw,
      nameWithPrefix: 'Đ/c ' + drafterRaw,
      title: ''
    };
  }

  function formatOfficerResolved(u) {
    const prefixName = 'Đ/c ' + u.fullName;
    return {
      matched: true,
      user: u,
      shortLabel: (u.shortNames && u.shortNames[0]) || u.fullName,
      fullLabel: prefixName + ' – ' + u.title,
      nameWithPrefix: prefixName,
      title: u.title
    };
  }

  function getDocRelation(doc, user) {
    if (!doc || !user || user.role === 'admin') return null;
    const resolved = resolveOfficer(doc.drafterRaw, doc.deptId);
    if (resolved.user && resolved.user.id === user.id) return 'drafter';
    if (String(doc.drafterRaw || '').trim().toLowerCase() === String(user.fullName || '').toLowerCase()) {
      return 'drafter';
    }
    // Kiểm tra thêm trường hợp được nêu tên phối hợp/bút phê trong ghi chú văn bản
    const noteText = String(doc.note || '').toLowerCase();
    if (noteText) {
      const tokens = [user.fullName].concat(Array.isArray(user.shortNames) ? user.shortNames : []);
      for (let i = 0; i < tokens.length; i++) {
        const tk = String(tokens[i] || '').trim().toLowerCase();
        if (tk.length >= 2 && noteText.indexOf(tk) !== -1) return 'mentioned';
      }
    }
    return null;
  }

  function isDocMine(doc, user) {
    return !!getDocRelation(doc, user);
  }

  function isDocOverdue(doc) {
    if (!doc || doc.status === 'Đã xử lý' || !doc.deadline) return false;
    return doc.deadline < getTodayISO();
  }

  /**
   * Kiểm tra xem cán bộ có đang nghỉ phép / đi công tác trùng vào khoảng ngày giao việc hay không
   */
  function checkOfficerLeaveConflict(userId, checkStartISO, checkEndISO) {
    if (!userId) return null;
    const start = checkStartISO || getTodayISO();
    const end = checkEndISO || start;
    const conflicts = db.leaves.filter(function (lv) {
      if (lv.userId !== userId) return false;
      if (lv.status === 'Từ chối') return false;
      // Kiểm tra giao nhau khoảng ngày [lv.startDate, lv.endDate] và [start, end]
      return lv.startDate <= end && lv.endDate >= start;
    });
    return conflicts.length > 0 ? conflicts[0] : null;
  }

  function getLeaveTypeMeta(code) {
    const found = SEED.LOAI_NGHI_PHEP.find(function (t) { return t.code === code; });
    return found || SEED.LOAI_NGHI_PHEP[0];
  }

  /**
   * Tính số ngày phép năm còn lại của cán bộ (Quỹ phép năm - đã dùng đầu năm - tổng đơn Nghỉ phép năm Đã duyệt)
   */
  function calcRemainingAnnualLeave(user) {
    if (!user) return 0;
    const quota = Number(user.annualQuota || 12);
    const baseUsed = Number(user.usedLeaveBase || 0);
    const approvedAnnual = db.leaves
      .filter(function (lv) {
        return lv.userId === user.id && lv.status === 'Đã duyệt' && lv.leaveType === 'annual';
      })
      .reduce(function (sum, lv) {
        return sum + Number(lv.days || 0);
      }, 0);
    return Math.max(0, Math.round((quota - baseUsed - approvedAnnual) * 10) / 10);
  }

  /* ========================================================================
     QUẢN LÝ PHIÊN ĐĂNG NHẬP & TIN NHẮN CHƯA ĐỌC
     ======================================================================== */

  function restoreSession() {
    try {
      const raw =
        window.localStorage.getItem(SESSION_KEY) ||
        window.sessionStorage.getItem(SESSION_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      const found = db.users.find(function (u) {
        return u.id === parsed.userId && u.active !== false;
      });
      if (!found) return false;
      applyLoginUser(found, false);
      return true;
    } catch (_) {
      return false;
    }
  }

  function applyLoginUser(user, remember, persistStorage) {
    ui.currentUser = user;
    if (user.role === 'admin') {
      ui.scopeDeptId = 'ALL';
      ui.chatRoomDeptId = db.departments[0] ? db.departments[0].id : 'NV.IV';
    } else {
      ui.scopeDeptId = user.deptId;
      ui.chatRoomDeptId = user.deptId;
    }

    if (persistStorage) {
      const payload = JSON.stringify({ userId: user.id, ts: Date.now() });
      if (remember) {
        window.localStorage.setItem(SESSION_KEY, payload);
      } else {
        window.sessionStorage.setItem(SESSION_KEY, payload);
      }
    }
  }

  function logout() {
    ui.currentUser = null;
    ui.onlyMyTasks = false;
    ui.chatAttachedDoc = null;
    window.localStorage.removeItem(SESSION_KEY);
    window.sessionStorage.removeItem(SESSION_KEY);
    renderShell();
  }

  function getUnreadChatCount() {
    if (!ui.currentUser) return 0;
    const room = ui.currentUser.role === 'admin' ? ui.chatRoomDeptId : ui.currentUser.deptId;
    let readMap = {};
    try {
      readMap = JSON.parse(window.localStorage.getItem(CHAT_READ_KEY) || '{}');
    } catch (_) {}
    const key = ui.currentUser.id + '_' + room;
    // Mặc định hiển thị các tin nhắn gửi trong sáng 10/12/2026 của người khác là tin mới nếu chưa mở tab Chat
    const lastRead = readMap[key] || 1796800000000;
    return db.messages.filter(function (m) {
      return m.deptId === room && m.senderId !== ui.currentUser.id && (m.ts || 0) > lastRead;
    }).length;
  }

  function markChatRoomAsRead(roomDeptId) {
    if (!ui.currentUser || !roomDeptId) return;
    let readMap = {};
    try {
      readMap = JSON.parse(window.localStorage.getItem(CHAT_READ_KEY) || '{}');
    } catch (_) {}
    const maxMsgTs = db.messages.reduce(function (mx, m) {
      return Math.max(mx, m.ts || 0);
    }, Date.now());
    readMap[ui.currentUser.id + '_' + roomDeptId] = maxMsgTs + 1000;
    window.localStorage.setItem(CHAT_READ_KEY, JSON.stringify(readMap));
  }

  function getPendingLeavesCount() {
    if (!ui.currentUser) return 0;
    return getScopedLeaves().filter(function (l) {
      return l.status === 'Chờ duyệt';
    }).length;
  }

  /* ========================================================================
     TRUY VẤN DỮ LIỆU THEO PHẠM VI PHÒNG BAN (SCOPE)
     ======================================================================== */

  function getScopedDocs() {
    return (db.documents || []).filter(function (d) {
      if (ui.scopeDeptId !== 'ALL' && d.deptId !== ui.scopeDeptId) return false;
      return true;
    });
  }

  function getScopedTasks() {
    return (db.tasks || []).filter(function (t) {
      if (ui.scopeDeptId !== 'ALL' && t.deptId !== ui.scopeDeptId) return false;
      return true;
    });
  }

  function getTaskRelation(task, user) {
    if (!task || !user || user.role === 'admin') return null;
    const resolved = resolveOfficer(task.assigneeRaw, task.deptId);
    if (resolved.user && resolved.user.id === user.id) return 'lead';
    if (String(task.assigneeRaw || '').trim().toLowerCase() === String(user.fullName || '').toLowerCase()) {
      return 'lead';
    }
    const coordRaw = String(task.coordinators || '').trim();
    if (coordRaw) {
      if (coordRaw.toLowerCase().indexOf('toàn thể') !== -1 && user.deptId === task.deptId) {
        return 'coord';
      }
      const parts = coordRaw.split(/[,;/•&]+/);
      for (let i = 0; i < parts.length; i++) {
        const cleanPart = parts[i].replace(/^(đ\/c|đồng chí)\s+/i, '').trim();
        if (!cleanPart) continue;
        const cRes = resolveOfficer(cleanPart, task.deptId);
        if (cRes.user && cRes.user.id === user.id) return 'coord';
      }
    }
    return null;
  }

  function isTaskMine(task, user) {
    return !!getTaskRelation(task, user);
  }

  function isTaskOverdue(task) {
    if (!task || task.status === 'Đã xử lý' || !task.deadline) return false;
    return task.deadline < getTodayISO();
  }

  function getScopedUsers() {
    return db.users.filter(function (u) {
      if (u.role === 'admin') return false;
      if (ui.scopeDeptId !== 'ALL' && u.deptId !== ui.scopeDeptId) return false;
      return true;
    });
  }

  function getScopedLeaves() {
    return db.leaves.filter(function (lv) {
      if (ui.scopeDeptId !== 'ALL' && lv.deptId !== ui.scopeDeptId) return false;
      return true;
    });
  }

  function computeDocKpis(docs) {
    let todo = 0;
    let doing = 0;
    let done = 0;
    let overdue = 0;
    docs.forEach(function (d) {
      if (d.status === 'Chưa xử lý') todo++;
      else if (d.status === 'Đang xử lý') doing++;
      else if (d.status === 'Đã xử lý') done++;
      if (isDocOverdue(d)) overdue++;
    });
    return {
      total: docs.length,
      todo: todo,
      doing: doing,
      done: done,
      overdue: overdue
    };
  }

  /* ========================================================================
     POPUP HỆ THỐNG ĐỒNG BỘ (MODAL, CONFIRM DIALOG & TOAST)
     ======================================================================== */

  const MODAL_ICONS = {
    info: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9 12l2 2 4-4"/></svg>',
    doc: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
    task: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 10l2 2 4-4"/><line x1="8" y1="16" x2="16" y2="16"/></svg>',
    leave: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="17" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
    user: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/></svg>',
    key: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg>',
    report: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><polyline points="9 15 12 18 15 15"/></svg>',
    danger: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>'
  };

  const UI_ICONS = {
    search: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
    chat: '<svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    list: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>',
    kanban: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="5" height="18" rx="1"/><rect x="10" y="3" width="5" height="12" rx="1"/><rect x="17" y="3" width="5" height="15" rx="1"/></svg>',
    star: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
    key: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg>',
    lock: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
    report: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><polyline points="9 15 12 18 15 15"/></svg>',
    calendar: '<svg width="14.5" height="14.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>'
  };

  /* ========================================================================
     BỘ LỌC KỲ THỜI GIAN & XUẤT BÁO CÁO (THÁNG • QUÝ • NĂM • TỰ CHỌN NGÀY)
     ======================================================================== */

  const QUARTER_META = {
    Q1: { label: 'Quý I (Tháng 01 – 03)', startM: 1, endM: 3, slug: 'Quy_I' },
    Q2: { label: 'Quý II (Tháng 04 – 06)', startM: 4, endM: 6, slug: 'Quy_II' },
    H1: { label: '6 tháng đầu năm (Tháng 01 – 06)', startM: 1, endM: 6, slug: '6_Thang_Dau_Nam' },
    Q3: { label: 'Quý III (Tháng 07 – 09)', startM: 7, endM: 9, slug: 'Quy_III' },
    '9M': { label: '9 tháng đầu năm (Tháng 01 – 09)', startM: 1, endM: 9, slug: '9_Thang_Dau_Nam' },
    Q4: { label: 'Quý IV (Tháng 10 – 12)', startM: 10, endM: 12, slug: 'Quy_IV' },
    H2: { label: '6 tháng cuối năm (Tháng 07 – 12)', startM: 7, endM: 12, slug: '6_Thang_Cuoi_Nam' }
  };

  function resolvePeriodRange(mode, year, month, quarter, fromDate, toDate) {
    const y = parseInt(year, 10) || 2026;
    if (mode === 'month') {
      const m = Math.min(12, Math.max(1, parseInt(month, 10) || 1));
      const mm = String(m).padStart(2, '0');
      const lastDay = new Date(y, m, 0).getDate();
      return {
        mode: 'month',
        start: y + '-' + mm + '-01',
        end: y + '-' + mm + '-' + String(lastDay).padStart(2, '0'),
        label: 'Tháng ' + mm + ' năm ' + y,
        slug: 'Thang_' + mm + '_' + y
      };
    }
    if (mode === 'quarter') {
      const qKey = QUARTER_META[quarter] ? quarter : 'Q1';
      const q = QUARTER_META[qKey];
      const sm = String(q.startM).padStart(2, '0');
      const em = String(q.endM).padStart(2, '0');
      const lastDay = new Date(y, q.endM, 0).getDate();
      return {
        mode: 'quarter',
        start: y + '-' + sm + '-01',
        end: y + '-' + em + '-' + String(lastDay).padStart(2, '0'),
        label: q.label + ' năm ' + y,
        slug: q.slug + '_' + y
      };
    }
    if (mode === 'year') {
      return {
        mode: 'year',
        start: y + '-01-01',
        end: y + '-12-31',
        label: 'Năm ' + y,
        slug: 'Nam_' + y
      };
    }
    if (mode === 'custom') {
      let s = fromDate || y + '-01-01';
      let e = toDate || getTodayISO();
      if (e < s) {
        const tmp = s;
        s = e;
        e = tmp;
      }
      return {
        mode: 'custom',
        start: s,
        end: e,
        label: 'Từ ngày ' + formatDateVN(s) + ' đến ngày ' + formatDateVN(e),
        slug: 'Tu_' + s + '_den_' + e
      };
    }
    return {
      mode: 'all',
      start: '',
      end: '',
      label: 'Toàn bộ thời gian',
      slug: 'Tat_Ca'
    };
  }

  function getActiveUiPeriodRange() {
    return resolvePeriodRange(
      ui.periodMode,
      ui.periodYear,
      ui.periodMonth,
      ui.periodQuarter,
      ui.periodFrom,
      ui.periodTo
    );
  }

  function isDateInRange(isoDate, range) {
    if (!range || range.mode === 'all' || (!range.start && !range.end)) return true;
    if (!isoDate) return false;
    if (range.start && isoDate < range.start) return false;
    if (range.end && isoDate > range.end) return false;
    return true;
  }

  function isSpanOverlappingRange(startIso, endIso, range) {
    if (!range || range.mode === 'all' || (!range.start && !range.end)) return true;
    const s = startIso || endIso || '';
    const e = endIso || startIso || '';
    if (!s) return false;
    if (range.start && e < range.start) return false;
    if (range.end && s > range.end) return false;
    return true;
  }

  function buildInlinePeriodBarHtml() {
    const years = [2025, 2026, 2027];
    const yearSelectHtml =
      '<select id="inlinePeriodYear" class="form-control">' +
      years
        .map(function (yr) {
          return '<option value="' + yr + '"' + (Number(ui.periodYear) === yr ? ' selected' : '') + '>Năm ' + yr + '</option>';
        })
        .join('') +
      '</select>';

    let subControls = '';
    if (ui.periodMode === 'month') {
      subControls =
        '<select id="inlinePeriodMonth" class="form-control">' +
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
          .map(function (m) {
            return (
              '<option value="' +
              m +
              '"' +
              (Number(ui.periodMonth) === m ? ' selected' : '') +
              '>Tháng ' +
              String(m).padStart(2, '0') +
              '</option>'
            );
          })
          .join('') +
        '</select>' +
        yearSelectHtml;
    } else if (ui.periodMode === 'quarter') {
      subControls =
        '<select id="inlinePeriodQuarter" class="form-control">' +
        Object.keys(QUARTER_META)
          .map(function (qk) {
            return (
              '<option value="' +
              qk +
              '"' +
              (ui.periodQuarter === qk ? ' selected' : '') +
              '>' +
              esc(QUARTER_META[qk].label) +
              '</option>'
            );
          })
          .join('') +
        '</select>' +
        yearSelectHtml;
    } else if (ui.periodMode === 'year') {
      subControls = yearSelectHtml;
    } else if (ui.periodMode === 'custom') {
      subControls =
        '<input type="date" id="inlinePeriodFrom" class="form-control" value="' +
        esc(ui.periodFrom) +
        '">' +
        '<span style="color:var(--text-muted)">→</span>' +
        '<input type="date" id="inlinePeriodTo" class="form-control" value="' +
        esc(ui.periodTo) +
        '">';
    }

    return (
      '<div class="inline-period-bar" style="margin-bottom:0;padding:4px 8px">' +
      '<span class="period-bar-label">' +
      UI_ICONS.calendar +
      ' Kỳ:</span>' +
      '<select id="inlinePeriodMode" class="form-control" style="font-weight:600">' +
      '<option value="all"' + (ui.periodMode === 'all' ? ' selected' : '') + '>Tất cả thời gian</option>' +
      '<option value="month"' + (ui.periodMode === 'month' ? ' selected' : '') + '>Theo Tháng</option>' +
      '<option value="quarter"' + (ui.periodMode === 'quarter' ? ' selected' : '') + '>Theo Quý / 6 tháng</option>' +
      '<option value="year"' + (ui.periodMode === 'year' ? ' selected' : '') + '>Theo Năm</option>' +
      '<option value="custom"' + (ui.periodMode === 'custom' ? ' selected' : '') + '>Từ ngày – đến ngày</option>' +
      '</select>' +
      subControls +
      (ui.periodMode !== 'all'
        ? '<button type="button" class="btn btn-sm btn-secondary" id="inlinePeriodResetBtn" title="Xem toàn bộ thời gian">✕ Bỏ lọc</button>'
        : '') +
      '</div>'
    );
  }

  function bindInlinePeriodBarEvents() {
    const modeEl = document.getElementById('inlinePeriodMode');
    if (modeEl) {
      modeEl.addEventListener('change', function (e) {
        ui.periodMode = e.target.value;
        renderActiveView();
      });
    }
    const monthEl = document.getElementById('inlinePeriodMonth');
    if (monthEl) {
      monthEl.addEventListener('change', function (e) {
        ui.periodMonth = parseInt(e.target.value, 10) || 1;
        renderActiveView();
      });
    }
    const quarterEl = document.getElementById('inlinePeriodQuarter');
    if (quarterEl) {
      quarterEl.addEventListener('change', function (e) {
        ui.periodQuarter = e.target.value;
        renderActiveView();
      });
    }
    const yearEl = document.getElementById('inlinePeriodYear');
    if (yearEl) {
      yearEl.addEventListener('change', function (e) {
        ui.periodYear = parseInt(e.target.value, 10) || 2026;
        renderActiveView();
      });
    }
    const fromEl = document.getElementById('inlinePeriodFrom');
    if (fromEl) {
      fromEl.addEventListener('change', function (e) {
        ui.periodFrom = e.target.value;
        if (ui.periodTo && ui.periodTo < ui.periodFrom) ui.periodTo = ui.periodFrom;
        renderActiveView();
      });
    }
    const toEl = document.getElementById('inlinePeriodTo');
    if (toEl) {
      toEl.addEventListener('change', function (e) {
        ui.periodTo = e.target.value;
        renderActiveView();
      });
    }
    const resetEl = document.getElementById('inlinePeriodResetBtn');
    if (resetEl) {
      resetEl.addEventListener('click', function () {
        ui.periodMode = 'all';
        renderActiveView();
      });
    }
    const openRepBtn = document.getElementById('inlineOpenReportModalBtn');
    if (openRepBtn) {
      openRepBtn.addEventListener('click', function () {
        openReportExportModal(openRepBtn.getAttribute('data-report-scope') || 'both_books');
      });
    }
  }

  function buildSmartOfficerOptionsHtml(records, rawField, selectedVal) {
    const map = {};
    getScopedUsers().forEach(function (u) {
      map[u.id] = { key: u.id, label: 'Đ/c ' + u.fullName + (u.title ? ' (' + u.title + ')' : ''), count: 0 };
    });
    let emptyCount = 0;
    records.forEach(function (item) {
      const raw = String(item[rawField] || '').trim();
      if (!raw) {
        emptyCount++;
        return;
      }
      const res = resolveOfficer(raw, item.deptId);
      const k = res.user ? res.user.id : raw;
      if (!map[k]) {
        map[k] = {
          key: k,
          label: res.fullLabel,
          count: 0
        };
      }
      map[k].count++;
    });

    const sortedKeys = Object.keys(map).sort(function (a, b) {
      return map[b].count - map[a].count;
    });

    let html = '';
    sortedKeys.forEach(function (k) {
      html +=
        '<option value="' +
        esc(k) +
        '"' +
        (selectedVal === k ? ' selected' : '') +
        '>' +
        esc(map[k].label) +
        ' (' +
        map[k].count +
        ')</option>';
    });
    if (emptyCount > 0) {
      html +=
        '<option value="__EMPTY__"' +
        (selectedVal === '__EMPTY__' ? ' selected' : '') +
        '>Chưa ghi tên người tham mưu (' +
        emptyCount +
        ')</option>';
    }
    return html;
  }

  function showToast(msg, type) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const item = document.createElement('div');
    const kind = type || 'success';
    item.className = 'toast-item ' + kind;
    const iconSvg =
      kind === 'error'
        ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>'
        : kind === 'warn'
        ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>'
        : '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M8.5 12.5l2.3 2.3 4.7-4.8"/></svg>';
    item.innerHTML =
      '<span class="toast-icon-box">' +
      iconSvg +
      '</span>' +
      '<span style="flex:1;line-height:1.35">' +
      esc(msg) +
      '</span>' +
      '<button type="button" class="toast-close-btn" aria-label="Đóng">✕</button>';
    const closeBtn = item.querySelector('.toast-close-btn');
    if (closeBtn) {
      closeBtn.addEventListener('click', function () {
        if (item.parentNode) item.parentNode.removeChild(item);
      });
    }
    container.appendChild(item);
    setTimeout(function () {
      if (item.parentNode) item.parentNode.removeChild(item);
    }, 3400);
  }

  function openModal(title, bodyHtml, footerHtml, options) {
    const opts = options || {};
    const backdrop = document.getElementById('appModalBackdrop');
    const dialog = document.getElementById('appModalDialog');
    const iconEl = document.getElementById('appModalIcon');
    const subEl = document.getElementById('appModalSubtitle');

    if (dialog) {
      let cls = 'modal-dialog';
      if (opts.size === 'sm') cls += ' modal-sm';
      else if (opts.size === 'lg') cls += ' modal-lg';
      if (opts.danger) cls += ' is-danger';
      else if (opts.warn) cls += ' is-warn';
      dialog.className = cls;
    }
    if (iconEl) {
      iconEl.className =
        'modal-title-icon' + (opts.danger ? ' danger' : opts.warn ? ' warn' : '');
      const iconKey = opts.danger ? 'danger' : opts.icon || 'info';
      iconEl.innerHTML = MODAL_ICONS[iconKey] || MODAL_ICONS.info;
    }
    document.getElementById('appModalTitle').innerHTML = title;
    if (subEl) {
      const defaultSub = ui.currentUser
        ? 'Thanh tra tỉnh Cao Bằng • ' + getDeptName(ui.scopeDeptId)
        : 'Thanh tra tỉnh Cao Bằng';
      subEl.textContent = opts.subtitle || defaultSub;
    }
    document.getElementById('appModalBody').innerHTML = bodyHtml;
    document.getElementById('appModalFooter').innerHTML = footerHtml || '';
    backdrop.classList.remove('hidden');
  }

  function openConfirmModal(cfg) {
    const title = cfg.title || 'Xác nhận thao tác';
    const message = cfg.message || '';
    const confirmLabel = cfg.confirmLabel || 'Xác nhận';
    const isDanger = cfg.danger !== false;

    const bodyHtml =
      '<div class="modal-confirm-box' +
      (isDanger ? ' danger' : '') +
      '">' +
      message +
      '</div>';

    const footerHtml =
      '<button type="button" class="btn btn-secondary" id="sysConfirmCancelBtn">Hủy bỏ</button>' +
      '<button type="button" class="btn ' +
      (isDanger ? 'btn-danger-solid' : 'btn-primary') +
      '" id="sysConfirmOkBtn">' +
      esc(confirmLabel) +
      '</button>';

    openModal(esc(title), bodyHtml, footerHtml, {
      size: 'sm',
      danger: isDanger,
      subtitle: isDanger ? 'Thao tác cần xác nhận an toàn dữ liệu' : undefined
    });

    document.getElementById('sysConfirmCancelBtn').addEventListener('click', closeModal);
    document.getElementById('sysConfirmOkBtn').addEventListener('click', function () {
      closeModal();
      if (typeof cfg.onConfirm === 'function') cfg.onConfirm();
    });
  }

  function closeModal() {
    const backdrop = document.getElementById('appModalBackdrop');
    if (backdrop) backdrop.classList.add('hidden');
  }

  function saveAndRender() {
    // Đồng bộ lại thông tin currentUser nếu có chỉnh sửa
    if (ui.currentUser) {
      const refreshed = db.users.find(function (u) { return u.id === ui.currentUser.id; });
      if (refreshed) ui.currentUser = refreshed;
    }
    SYNC.persistState(db);
    renderAppChrome();
    renderActiveView();
  }

  /* ========================================================================
     RENDER SHELL, HEADER, SIDEBAR & BOTTOM NAV
     ======================================================================== */

  function renderShell() {
    const loginScreen = document.getElementById('loginScreen');
    const appShell = document.getElementById('appShell');

    if (!ui.currentUser) {
      loginScreen.classList.remove('hidden');
      appShell.classList.add('hidden');
      return;
    }

    loginScreen.classList.add('hidden');
    appShell.classList.remove('hidden');
    renderAppChrome();
    renderActiveView();
  }

  function renderAppChrome() {
    if (!ui.currentUser) return;

    // 1. Hiển thị động tên Phòng đang đăng nhập ở dưới "Thanh tra tỉnh Cao Bằng" (Sidebar Footer & Header)
    const isAllAdminView = isAdmin(ui.currentUser) && ui.scopeDeptId === 'ALL';
    const activeDeptText = isAllAdminView
      ? ''
      : isAdmin(ui.currentUser)
      ? getDeptName(ui.scopeDeptId)
      : getDeptName(ui.currentUser.deptId);

    const sidebarDeptEl = document.getElementById('sidebarFooterDeptName');
    if (sidebarDeptEl) {
      sidebarDeptEl.textContent = activeDeptText || 'Hệ thống quản lý văn bản, nội bộ';
    }

    const headerSubEl = document.getElementById('headerSystemSubtitle');
    if (headerSubEl) {
      headerSubEl.textContent =
        'HỆ THỐNG QUẢN LÝ VĂN BẢN, NỘI BỘ' +
        (activeDeptText ? ' — ' + activeDeptText.toUpperCase() : '');
    }

    // Header Department Scope Selector (cho Admin) hoặc Badge tên phòng (cho Trưởng phòng / Cán bộ)
    const scopeContainer = document.getElementById('headerDeptScopeWrap');
    if (isAdmin(ui.currentUser)) {
      let opts = '<option value="ALL"' + (ui.scopeDeptId === 'ALL' ? ' selected' : '') + '>Toàn cơ quan (' + db.departments.length + ' đơn vị)</option>';
      db.departments.forEach(function (d) {
        opts += '<option value="' + esc(d.id) + '"' + (ui.scopeDeptId === d.id ? ' selected' : '') + '>' + esc(d.name) + '</option>';
      });
      scopeContainer.innerHTML =
        '<select id="headerDeptSelect" class="dept-scope-select" title="Chuyển góc nhìn giám sát Phòng/Ban">' +
        opts +
        '</select>';
      document.getElementById('headerDeptSelect').addEventListener('change', function (e) {
        ui.scopeDeptId = e.target.value;
        if (ui.scopeDeptId !== 'ALL') {
          ui.chatRoomDeptId = ui.scopeDeptId;
        }
        renderAppChrome();
        renderActiveView();
        showToast('Đã chuyển đơn vị giám sát: ' + getDeptName(ui.scopeDeptId));
      });
    } else {
      scopeContainer.innerHTML =
        '<span class="dept-badge-static">' + esc(getDeptName(ui.currentUser.deptId)) + '</span>';
    }

    // 2. User Chip (Admin không ghi tên cá nhân, chỉ hiển thị gọn "Admin")
    document.getElementById('headerUserAvatar').textContent = isAdmin(ui.currentUser) ? 'AD' : getInitials(ui.currentUser.fullName);
    document.getElementById('headerUserName').textContent = isAdmin(ui.currentUser)
      ? 'Admin'
      : 'Đ/c ' + ui.currentUser.fullName;
    const roleChipEl = document.getElementById('headerUserRole');
    if (isAdmin(ui.currentUser) || !ui.currentUser.title) {
      roleChipEl.textContent = '';
      roleChipEl.classList.add('hidden');
    } else {
      roleChipEl.textContent =
        ui.currentUser.title +
        (ui.currentUser.title === 'Phó trưởng phòng' && ui.currentUser.isAuthorizedDeputy ? ' (Ủy quyền)' : '');
      roleChipEl.classList.remove('hidden');
    }

    // 4. Active states & Badges cho Desktop Sidebar, Header Sync & Mobile Bottom Nav
    const unreadChat = getUnreadChatCount();
    const pendingLeaves = canManageDept(ui.currentUser, ui.scopeDeptId === 'ALL' ? null : ui.scopeDeptId)
      ? getPendingLeavesCount()
      : 0;
    const totalDocsCount = getScopedDocs().length;
    const openTasksCount = getScopedTasks().filter(function (t) { return t.status !== 'Đã xử lý'; }).length;

    const syncDotEl = document.getElementById('headerSyncDot');
    const syncLabelEl = document.getElementById('headerSyncLabel');
    if (syncDotEl && syncLabelEl) {
      const st = ui.syncInfo && ui.syncInfo.status;
      syncDotEl.className = 'sync-pill' + (st === 'online' ? ' online' : st === 'error' ? ' error' : '');
      syncLabelEl.textContent = st === 'online' ? 'Đồng bộ' : st === 'connecting' ? 'Đang nối...' : 'Đã lưu';
      syncDotEl.title = (ui.syncInfo && ui.syncInfo.detail) || 'Lưu trữ tự động';
    }

    document.querySelectorAll('.nav-item[data-tab]').forEach(function (btn) {
      const tab = btn.getAttribute('data-tab');
      btn.classList.toggle('active', tab === ui.activeTab);
    });

    const sideDocBadge = document.getElementById('sidebarDocBadge');
    if (sideDocBadge) {
      sideDocBadge.textContent = totalDocsCount;
    }

    const sideTaskBadge = document.getElementById('sidebarTaskBadge');
    if (sideTaskBadge) {
      sideTaskBadge.textContent = openTasksCount;
      sideTaskBadge.classList.toggle('hidden', openTasksCount <= 0);
    }

    const sideChatBadge = document.getElementById('sidebarChatBadge');
    if (sideChatBadge) {
      sideChatBadge.textContent = unreadChat;
      sideChatBadge.classList.toggle('hidden', unreadChat <= 0);
    }

    const sideLeaveBadge = document.getElementById('sidebarLeaveBadge');
    if (sideLeaveBadge) {
      sideLeaveBadge.textContent = pendingLeaves;
      sideLeaveBadge.classList.toggle('hidden', pendingLeaves <= 0);
    }

    // Mobile Bottom Nav active mapping
    const profileSubTabs = ['profile', 'staff', 'cloud'];
    document.querySelectorAll('.bottom-tab[data-tab]').forEach(function (btn) {
      const tab = btn.getAttribute('data-tab');
      const isActive =
        tab === ui.activeTab ||
        (tab === 'profile' && profileSubTabs.indexOf(ui.activeTab) !== -1);
      btn.classList.toggle('active', isActive);
    });

    const mobChatBadge = document.getElementById('mobileChatBadge');
    if (mobChatBadge) {
      mobChatBadge.textContent = unreadChat;
      mobChatBadge.classList.toggle('hidden', unreadChat <= 0);
    }

    const mobLeaveBadge = document.getElementById('mobileLeaveBadge');
    if (mobLeaveBadge) {
      mobLeaveBadge.textContent = pendingLeaves;
      mobLeaveBadge.classList.toggle('hidden', pendingLeaves <= 0);
    }
  }

  function switchTab(tabName) {
    ui.activeTab = tabName;
    if (tabName === 'chat') {
      const room = isAdmin(ui.currentUser) ? ui.chatRoomDeptId : ui.currentUser.deptId;
      markChatRoomAsRead(room);
    }
    renderAppChrome();
    renderActiveView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function destroyCharts() {
    Object.keys(charts).forEach(function (k) {
      if (charts[k]) {
        try { charts[k].destroy(); } catch (_) {}
        charts[k] = null;
      }
    });
  }

  function renderActiveView() {
    destroyCharts();
    const container = document.getElementById('mainViewContainer');
    if (!container || !ui.currentUser) return;

    switch (ui.activeTab) {
      case 'dashboard':
        renderDashboardView(container);
        break;
      case 'documents':
        renderDocumentsView(container);
        break;
      case 'tasks':
        renderTasksView(container);
        break;
      case 'leaves':
        renderLeavesView(container);
        break;
      case 'chat':
        renderChatView(container);
        break;
      case 'staff':
        renderStaffAndDeptsView(container);
        break;
      case 'cloud':
        renderCloudConfigView(container);
        break;
      case 'profile':
        renderMobileProfileHub(container);
        break;
      default:
        renderDashboardView(container);
    }
  }

  /* ========================================================================
     1. TỔNG QUAN & THỐNG KÊ (5 KPI BẤM ĐỂ LỌC + 3 BIỂU ĐỒ CHART.JS)
     ======================================================================== */

  function buildFiveKpiCardsHtml(kpis, activeFilter) {
    const donePct = kpis.total > 0 ? Math.round((kpis.done / kpis.total) * 100) + '% hoàn tất' : '0 văn bản';
    const items = [
      { key: 'all', cls: '', label: 'Tổng văn bản', val: kpis.total, foot: donePct },
      { key: 'todo', cls: 'kpi-todo', label: 'Chưa xử lý', val: kpis.todo, foot: 'Chờ triển khai' },
      { key: 'doing', cls: 'kpi-doing', label: 'Đang xử lý', val: kpis.doing, foot: 'Đang dự thảo' },
      { key: 'done', cls: 'kpi-done', label: 'Đã xử lý', val: kpis.done, foot: 'Đã ban hành' },
      { key: 'overdue', cls: 'kpi-overdue', label: 'Quá hạn', val: kpis.overdue, foot: kpis.overdue > 0 ? 'Cần đôn đốc ngay' : 'Đúng tiến độ' }
    ];

    return (
      '<div class="kpi-grid-5">' +
      items
        .map(function (it) {
          const isAct = activeFilter === it.key ? ' active-filter' : '';
          return (
            '<button type="button" class="kpi-card clickable ' +
            it.cls +
            isAct +
            '" data-kpi-filter="' +
            it.key +
            '">' +
            '<div class="kpi-label"><span>' +
            esc(it.label) +
            '</span></div>' +
            '<div class="kpi-value">' +
            it.val +
            '</div>' +
            '<div class="kpi-foot">' +
            esc(it.foot) +
            '</div>' +
            '</button>'
          );
        })
        .join('') +
      '</div>'
    );
  }

  function buildMyPriorityHubHtml(activeRange) {
    const u = ui.currentUser;
    if (!u || isAdmin(u)) return '';

    const myTasks = getScopedTasks()
      .filter(function (t) {
        return isTaskMine(t, u) && isSpanOverlappingRange(t.startDate, t.deadline, activeRange);
      })
      .sort(function (a, b) {
        const aDone = a.status === 'Đã xử lý' ? 1 : 0;
        const bDone = b.status === 'Đã xử lý' ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        const aOver = isTaskOverdue(a) ? 0 : 1;
        const bOver = isTaskOverdue(b) ? 0 : 1;
        if (aOver !== bOver) return aOver - bOver;
        const aRel = getTaskRelation(a, u) === 'lead' ? 0 : 1;
        const bRel = getTaskRelation(b, u) === 'lead' ? 0 : 1;
        if (aRel !== bRel) return aRel - bRel;
        return String(a.deadline || '9999').localeCompare(String(b.deadline || '9999'));
      });

    const myDocs = getScopedDocs()
      .filter(function (d) {
        return isDocMine(d, u) && isDateInRange(d.issueDate, activeRange);
      })
      .sort(function (a, b) {
        const aDone = a.status === 'Đã xử lý' ? 1 : 0;
        const bDone = b.status === 'Đã xử lý' ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        const aOver = isDocOverdue(a) ? 0 : 1;
        const bOver = isDocOverdue(b) ? 0 : 1;
        if (aOver !== bOver) return aOver - bOver;
        return String(b.issueDate || '').localeCompare(String(a.issueDate || ''));
      });

    const activeMyTasks = myTasks.filter(function (t) { return t.status !== 'Đã xử lý'; }).length;
    const overdueMyTasks = myTasks.filter(isTaskOverdue).length;
    const activeMyDocs = myDocs.filter(function (d) { return d.status !== 'Đã xử lý'; }).length;
    const overdueMyDocs = myDocs.filter(isDocOverdue).length;
    const remLeave = calcRemainingAnnualLeave(u);

    const taskListHtml =
      myTasks.length === 0
        ? '<div style="padding:18px 14px;font-size:12.5px;color:var(--text-muted);text-align:center">Chưa có đầu việc nào giao trực tiếp cho đồng chí trong kỳ này.</div>'
        : '<div class="my-item-list">' +
          myTasks
            .slice(0, 5)
            .map(function (t) {
              const rel = getTaskRelation(t, u);
              const overdue = isTaskOverdue(t);
              const pct = Math.min(100, Math.max(0, Number(t.progress || (t.status === 'Đã xử lý' ? 100 : 0))));
              const relBadge =
                rel === 'lead'
                  ? '<span class="badge-mine">★ Chủ trì</span>'
                  : '<span class="badge-coord">Phối hợp</span>';
              const stCls =
                t.status === 'Đã xử lý' ? 'badge-done' : t.status === 'Đang xử lý' ? 'badge-doing' : 'badge-todo';

              return (
                '<div class="my-item-row">' +
                '<div class="my-item-main">' +
                '<div class="my-item-top">' +
                relBadge +
                (t.code ? '<span class="doc-symbol">[' + esc(t.code) + ']</span>' : '') +
                (overdue ? '<span class="badge-status badge-overdue">Quá hạn</span>' : '') +
                '</div>' +
                '<div class="my-item-title" data-task-detail="' +
                esc(t.id) +
                '" title="Bấm xem chi tiết công việc">' +
                esc(t.title) +
                '</div>' +
                '<div class="my-item-meta">Hạn: <strong style="color:' +
                (overdue ? 'var(--danger)' : 'var(--text-secondary)') +
                '">' +
                formatDateVN(t.deadline) +
                '</strong> • Tiến độ: <strong>' +
                pct +
                '%</strong></div>' +
                '</div>' +
                '<div class="my-item-right">' +
                '<span class="badge-status ' +
                stCls +
                '">' +
                esc(t.status) +
                '</span>' +
                (t.status !== 'Đã xử lý'
                  ? '<button type="button" class="btn btn-sm btn-secondary" data-task-advance="' +
                    esc(t.id) +
                    '">' +
                    (t.status === 'Chưa xử lý' ? '→ Xử lý' : '✓ Xong') +
                    '</button>'
                  : '') +
                '</div>' +
                '</div>'
              );
            })
            .join('') +
          '</div>';

    const docListHtml =
      myDocs.length === 0
        ? '<div style="padding:18px 14px;font-size:12.5px;color:var(--text-muted);text-align:center">Chưa có văn bản tham mưu nào liên quan đến đồng chí trong kỳ này.</div>'
        : '<div class="my-item-list">' +
          myDocs
            .slice(0, 5)
            .map(function (d) {
              const docType = d.docType || SEED.classifyDocBySymbol(d.symbol, d.summary);
              const overdue = isDocOverdue(d);
              const stCls =
                d.status === 'Đã xử lý' ? 'badge-done' : d.status === 'Đang xử lý' ? 'badge-doing' : 'badge-todo';

              return (
                '<div class="my-item-row">' +
                '<div class="my-item-main">' +
                '<div class="my-item-top">' +
                '<span class="doc-symbol clickable-link" data-doc-detail="' +
                esc(d.id) +
                '">' +
                esc(d.symbol) +
                '</span>' +
                '<span class="doc-type-tag">' +
                esc(docType) +
                '</span>' +
                (overdue ? '<span class="badge-status badge-overdue">Quá hạn</span>' : '') +
                '</div>' +
                '<div class="my-item-title" data-doc-detail="' +
                esc(d.id) +
                '" title="Bấm xem chi tiết văn bản">' +
                esc(d.summary) +
                '</div>' +
                '<div class="my-item-meta">Ngày BH: ' +
                formatDateVN(d.issueDate) +
                (overdue || (d.deadline && d.deadline !== d.issueDate)
                  ? ' • Hạn: <strong style="color:' +
                    (overdue ? 'var(--danger)' : 'var(--text-secondary)') +
                    '">' +
                    formatDateVN(d.deadline) +
                    '</strong>'
                  : '') +
                '</div>' +
                '</div>' +
                '<div class="my-item-right">' +
                '<span class="badge-status ' +
                stCls +
                '">' +
                esc(d.status) +
                '</span>' +
                (d.status !== 'Đã xử lý'
                  ? '<button type="button" class="btn btn-sm btn-secondary" data-doc-advance="' +
                    esc(d.id) +
                    '">' +
                    (d.status === 'Chưa xử lý' ? '→ Xử lý' : '✓ Xong') +
                    '</button>'
                  : '') +
                '</div>' +
                '</div>'
              );
            })
            .join('') +
          '</div>';

    return (
      '<div class="my-priority-panel">' +
      '<div class="my-priority-header">' +
      '<div class="my-priority-user">' +
      '<div class="my-priority-avatar">' +
      esc(getInitials(u.fullName)) +
      '</div>' +
      '<div>' +
      '<h3 class="my-priority-title">Văn bản &amp; Giao việc của Đ/c ' +
      esc(u.fullName) +
      '</h3>' +
      '<p class="my-priority-sub">' +
      esc(u.title || 'Cán bộ') +
      ' • ' +
      esc(getDeptName(u.deptId)) +
      '</p>' +
      '</div>' +
      '</div>' +
      '<div class="my-priority-pills">' +
      '<button type="button" class="my-stat-chip' +
      (overdueMyTasks > 0 ? ' has-alert' : '') +
      '" id="myHubGoTasks">Giao việc: <strong>' +
      myTasks.length +
      '</strong>' +
      (activeMyTasks > 0 ? ' (' + activeMyTasks + ' đang mở)' : '') +
      '</button>' +
      '<button type="button" class="my-stat-chip' +
      (overdueMyDocs > 0 ? ' has-alert' : '') +
      '" id="myHubGoDocs">Văn bản: <strong>' +
      myDocs.length +
      '</strong>' +
      (activeMyDocs > 0 ? ' (' + activeMyDocs + ' chưa xong)' : '') +
      '</button>' +
      '<button type="button" class="my-stat-chip" id="myHubGoLeaves">Phép còn: <strong>' +
      remLeave +
      ' ngày</strong></button>' +
      '</div>' +
      '</div>' +
      '<div class="my-priority-grid">' +
      '<div class="my-priority-col">' +
      '<div class="my-col-head">' +
      '<span>Giao việc liên quan đến tôi (' +
      myTasks.length +
      ')</span>' +
      '<button type="button" class="btn btn-sm btn-secondary" id="myHubMoreTasks">Mở bảng việc →</button>' +
      '</div>' +
      taskListHtml +
      '</div>' +
      '<div class="my-priority-col">' +
      '<div class="my-col-head">' +
      '<span>Văn bản liên quan đến tôi (' +
      myDocs.length +
      ')</span>' +
      '<button type="button" class="btn btn-sm btn-secondary" id="myHubMoreDocs">Mở sổ VB của tôi →</button>' +
      '</div>' +
      docListHtml +
      '</div>' +
      '</div>' +
      '</div>'
    );
  }

  function renderDashboardView(container) {
    const activeRange = getActiveUiPeriodRange();
    const docs = getScopedDocs().filter(function (d) {
      return isDateInRange(d.issueDate, activeRange);
    });
    const kpis = computeDocKpis(docs);
    const today = getTodayISO();
    const leavesToday = getScopedLeaves().filter(function (lv) {
      return lv.status === 'Đã duyệt' && lv.startDate <= today && lv.endDate >= today;
    });
    const recentOrActiveDocs = docs
      .slice()
      .sort(function (a, b) {
        const aMine = isDocMine(a, ui.currentUser) ? 0 : 1;
        const bMine = isDocMine(b, ui.currentUser) ? 0 : 1;
        const aAct = a.status !== 'Đã xử lý' ? 0 : 1;
        const bAct = b.status !== 'Đã xử lý' ? 0 : 1;
        if (aAct !== bAct) return aAct - bAct;
        if (aMine !== bMine) return aMine - bMine;
        return String(b.issueDate || '').localeCompare(String(a.issueDate || ''));
      })
      .slice(0, 6);

    let html =
      '<div class="page-header">' +
      '<div>' +
      '<h2 class="page-title">Tổng quan điều hành</h2>' +
      '<p class="page-subtitle">' +
      esc(getDeptName(ui.scopeDeptId)) +
      ' • ' +
      esc(activeRange.label) +
      '</p>' +
      '</div>' +
      '<div class="page-actions">' +
      buildInlinePeriodBarHtml() +
      '<button type="button" class="btn btn-secondary" id="dashExportReportBtn">' + UI_ICONS.report + ' Xuất báo cáo</button>' +
      '<button type="button" class="btn btn-primary" id="dashAddDocBtn">+ Vào sổ văn bản</button>' +
      '</div>' +
      '</div>';

    // Ưu tiên hiển thị Văn bản & Giao việc của chính người đang đăng nhập lên đầu tiên
    html += buildMyPriorityHubHtml(activeRange);

    // Cảnh báo gọn nếu có văn bản quá hạn hoặc quân số vắng hôm nay
    if (kpis.overdue > 0 || leavesToday.length > 0) {
      const leaveNames = leavesToday.map(function (lv) {
        const u = db.users.find(function (x) { return x.id === lv.userId; });
        const meta = getLeaveTypeMeta(lv.leaveType);
        return (u ? 'Đ/c ' + u.fullName : lv.userId) + ' (' + meta.short + ')';
      });
      html +=
        '<div class="alert-box alert-warning">' +
        '<div>' +
        (kpis.overdue > 0
          ? '⚠️ <strong>' + kpis.overdue + ' văn bản quá hạn</strong> cần đôn đốc. '
          : '') +
        (leavesToday.length > 0
          ? 'Vắng mặt/công tác hôm nay (' + leavesToday.length + '): <strong>' + esc(leaveNames.join(', ')) + '</strong>.'
          : '') +
        '</div></div>';
    }

    // 5 thẻ KPI bấm để lọc nhanh
    html += buildFiveKpiCardsHtml(kpis, '');

    // 3 Biểu đồ gọn trên cùng 1 hàng ngang
    html +=
      '<div class="charts-row-3">' +
      '<div class="panel">' +
      '<div class="panel-header"><h3 class="panel-title">Trạng thái xử lý</h3></div>' +
      '<div class="panel-body"><div class="chart-box"><canvas id="chartStatusPie"></canvas></div></div>' +
      '</div>' +
      '<div class="panel">' +
      '<div class="panel-header"><h3 class="panel-title">Theo cán bộ tham mưu</h3></div>' +
      '<div class="panel-body"><div class="chart-box"><canvas id="chartOfficerBar"></canvas></div></div>' +
      '</div>' +
      '<div class="panel">' +
      '<div class="panel-header"><h3 class="panel-title">Tiến độ theo tháng</h3></div>' +
      '<div class="panel-body"><div class="chart-box"><canvas id="chartMonthlyStack"></canvas></div></div>' +
      '</div>' +
      '</div>';

    // Danh sách văn bản mới nhất / đang theo dõi
    html +=
      '<div class="panel">' +
      '<div class="panel-header">' +
      '<h3 class="panel-title">Văn bản cần chú ý &amp; mới ban hành</h3>' +
      '<button type="button" class="btn btn-sm btn-secondary" id="dashGoAllDocs">Xem tất cả (' + docs.length + ') →</button>' +
      '</div>' +
      renderDocListHtml(recentOrActiveDocs, { compactLimit: 6 }) +
      '</div>';

    container.innerHTML = html;
    bindInlinePeriodBarEvents();

    // Gắn sự kiện cho 5 thẻ KPI -> bấm để nhảy sang Sổ văn bản và lọc ngay
    container.querySelectorAll('[data-kpi-filter]').forEach(function (card) {
      card.addEventListener('click', function () {
        ui.docKpiFilter = card.getAttribute('data-kpi-filter');
        ui.docBookFilter = 'all';
        switchTab('documents');
      });
    });

    document.getElementById('dashAddDocBtn').addEventListener('click', function () {
      openDocModal(null);
    });
    document.getElementById('dashExportReportBtn').addEventListener('click', function () {
      openReportExportModal('full');
    });
    document.getElementById('dashGoAllDocs').addEventListener('click', function () {
      switchTab('documents');
    });

    const goMyTasksBtn = document.getElementById('myHubGoTasks');
    const moreMyTasksBtn = document.getElementById('myHubMoreTasks');
    if (goMyTasksBtn) {
      goMyTasksBtn.addEventListener('click', function () {
        ui.onlyMyTasks = true;
        switchTab('tasks');
      });
    }
    if (moreMyTasksBtn) {
      moreMyTasksBtn.addEventListener('click', function () {
        switchTab('tasks');
      });
    }

    const goMyDocsBtn = document.getElementById('myHubGoDocs');
    const moreMyDocsBtn = document.getElementById('myHubMoreDocs');
    if (goMyDocsBtn) {
      goMyDocsBtn.addEventListener('click', function () {
        ui.onlyMyTasks = true;
        switchTab('documents');
      });
    }
    if (moreMyDocsBtn) {
      moreMyDocsBtn.addEventListener('click', function () {
        ui.onlyMyTasks = true;
        switchTab('documents');
      });
    }

    const goMyLeavesBtn = document.getElementById('myHubGoLeaves');
    if (goMyLeavesBtn) {
      goMyLeavesBtn.addEventListener('click', function () {
        switchTab('leaves');
      });
    }

    bindDocRowEvents(container);
    bindTaskRowEvents(container);
    initDashboardCharts(docs, kpis);
  }

  function initDashboardCharts(docs, kpis) {
    if (!window.Chart) return;

    // 1. Biểu đồ tròn tỷ lệ trạng thái
    const pieCtx = document.getElementById('chartStatusPie');
    if (pieCtx) {
      const doingOnTime = Math.max(0, kpis.doing - docs.filter(function (d) { return d.status === 'Đang xử lý' && isDocOverdue(d); }).length);
      const todoOnTime = Math.max(0, kpis.todo - docs.filter(function (d) { return d.status === 'Chưa xử lý' && isDocOverdue(d); }).length);

      charts.statusPie = new window.Chart(pieCtx, {
        type: 'doughnut',
        data: {
          labels: ['Đã xử lý', 'Đang xử lý', 'Chưa xử lý', 'Quá hạn'],
          datasets: [
            {
              data: [kpis.done, doingOnTime, todoOnTime, kpis.overdue],
              backgroundColor: ['#10b981', '#3b82f6', '#f59e0b', '#ef4444'],
              borderWidth: 2,
              borderColor: '#ffffff'
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '60%',
          plugins: {
            legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 12 } } }
          },
          onClick: function (_, elements) {
            if (!elements || !elements.length) return;
            const idx = elements[0].index;
            const map = ['done', 'doing', 'todo', 'overdue'];
            ui.docKpiFilter = map[idx] || 'all';
            switchTab('documents');
          }
        }
      });
    }

    // 2. Biểu đồ cột ngang khối lượng văn bản theo từng Người tham mưu
    const barCtx = document.getElementById('chartOfficerBar');
    if (barCtx) {
      const officerCounts = {};
      docs.forEach(function (d) {
        const res = resolveOfficer(d.drafterRaw, d.deptId);
        const key = res.nameWithPrefix;
        if (!officerCounts[key]) {
          officerCounts[key] = { done: 0, active: 0, total: 0 };
        }
        if (d.status === 'Đã xử lý') officerCounts[key].done++;
        else officerCounts[key].active++;
        officerCounts[key].total++;
      });

      const sortedNames = Object.keys(officerCounts).sort(function (a, b) {
        return officerCounts[b].total - officerCounts[a].total;
      });

      charts.officerBar = new window.Chart(barCtx, {
        type: 'bar',
        data: {
          labels: sortedNames,
          datasets: [
            {
              label: 'Đã xử lý',
              data: sortedNames.map(function (n) { return officerCounts[n].done; }),
              backgroundColor: '#3387fd',
              borderRadius: 4
            },
            {
              label: 'Chưa / Đang xử lý',
              data: sortedNames.map(function (n) { return officerCounts[n].active; }),
              backgroundColor: '#f59e0b',
              borderRadius: 4
            }
          ]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            x: { stacked: true, beginAtZero: true, ticks: { stepSize: 1 } },
            y: { stacked: true, ticks: { font: { size: 11.5, weight: '600' } } }
          },
          plugins: {
            legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 12 } } }
          }
        }
      });
    }

    // 3. Biểu đồ cột chồng số lượng văn bản theo từng tháng (T1 -> T12)
    const monthCtx = document.getElementById('chartMonthlyStack');
    if (monthCtx) {
      const monthLabels = ['T01', 'T02', 'T03', 'T04', 'T05', 'T06', 'T07', 'T08', 'T09', 'T10', 'T11', 'T12'];
      const doneArr = new Array(12).fill(0);
      const doingArr = new Array(12).fill(0);
      const todoArr = new Array(12).fill(0);

      docs.forEach(function (d) {
        if (!d.issueDate) return;
        const m = parseInt(String(d.issueDate).split('-')[1], 10);
        if (m >= 1 && m <= 12) {
          const idx = m - 1;
          if (d.status === 'Đã xử lý') doneArr[idx]++;
          else if (d.status === 'Đang xử lý') doingArr[idx]++;
          else todoArr[idx]++;
        }
      });

      charts.monthlyStack = new window.Chart(monthCtx, {
        type: 'bar',
        data: {
          labels: monthLabels,
          datasets: [
            { label: 'Đã xử lý', data: doneArr, backgroundColor: '#10b981', borderRadius: 3 },
            { label: 'Đang xử lý', data: doingArr, backgroundColor: '#3b82f6', borderRadius: 3 },
            { label: 'Chưa xử lý', data: todoArr, backgroundColor: '#f59e0b', borderRadius: 3 }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            x: { stacked: true },
            y: { stacked: true, beginAtZero: true, ticks: { stepSize: 1 } }
          },
          plugins: {
            legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 12 } } }
          }
        }
      });
    }
  }

  /* ========================================================================
     2. QUẢN LÝ SỔ VĂN BẢN (THAM MƯU & VĂN BẢN ĐI - TABLE DESKTOP / CARD MOBILE)
     ======================================================================== */

  function renderDocumentsView(container) {
    const activeRange = getActiveUiPeriodRange();
    const allScopedDocs = getScopedDocs().filter(function (d) {
      return isDateInRange(d.issueDate, activeRange);
    });

    // Lọc theo Sổ (Tham mưu vs Văn bản đi) trước để tính KPI của sổ đang chọn
    const bookFilteredDocs = allScopedDocs.filter(function (d) {
      if (ui.docBookFilter !== 'all' && d.book !== ui.docBookFilter) return false;
      if (ui.onlyMyTasks && !isDocMine(d, ui.currentUser)) return false;
      return true;
    });

    const kpis = computeDocKpis(bookFilteredDocs);

    // Lọc chi tiết theo KPI, loại văn bản, người tham mưu, từ khóa
    const filteredDocs = bookFilteredDocs
      .filter(function (d) {
        if (ui.docKpiFilter === 'todo' && d.status !== 'Chưa xử lý') return false;
        if (ui.docKpiFilter === 'doing' && d.status !== 'Đang xử lý') return false;
        if (ui.docKpiFilter === 'done' && d.status !== 'Đã xử lý') return false;
        if (ui.docKpiFilter === 'overdue' && !isDocOverdue(d)) return false;

        const docType = d.docType || SEED.classifyDocBySymbol(d.symbol, d.summary);
        if (ui.docTypeFilter !== 'all' && docType !== ui.docTypeFilter) return false;

        if (ui.docDrafterFilter !== 'all') {
          const raw = String(d.drafterRaw || '').trim();
          if (ui.docDrafterFilter === '__EMPTY__') {
            if (raw !== '') return false;
          } else {
            const res = resolveOfficer(raw, d.deptId);
            const uid = res.user ? res.user.id : raw;
            if (uid !== ui.docDrafterFilter) return false;
          }
        }

        if (ui.docSearch.trim()) {
          const q = ui.docSearch.trim().toLowerCase();
          const res = resolveOfficer(d.drafterRaw, d.deptId);
          const hay = (
            (d.symbol || '') +
            ' ' +
            (d.summary || '') +
            ' ' +
            (d.recipient || '') +
            ' ' +
            (d.note || '') +
            ' ' +
            docType +
            ' ' +
            res.fullLabel +
            ' ' +
            (d.drafterRaw || '')
          ).toLowerCase();
          if (hay.indexOf(q) === -1) return false;
        }
        return true;
      })
      .sort(function (a, b) {
        // Ưu tiên văn bản liên quan đến người đang đăng nhập hiển thị lên đầu
        const aMine = isDocMine(a, ui.currentUser) ? 0 : 1;
        const bMine = isDocMine(b, ui.currentUser) ? 0 : 1;
        if (aMine !== bMine) return aMine - bMine;
        if (aMine === 0) {
          const aAct = a.status !== 'Đã xử lý' ? 0 : 1;
          const bAct = b.status !== 'Đã xử lý' ? 0 : 1;
          if (aAct !== bAct) return aAct - bAct;
        }
        const cmp = String(b.issueDate || '').localeCompare(String(a.issueDate || ''));
        if (cmp !== 0) return cmp;
        return Number(b.stt || 0) - Number(a.stt || 0);
      });

    const myDocsInScopeCount = allScopedDocs.filter(function (d) {
      if (ui.docBookFilter !== 'all' && d.book !== ui.docBookFilter) return false;
      return isDocMine(d, ui.currentUser);
    }).length;

    // Tập hợp các loại văn bản hiện có để tạo bộ lọc chính xác
    const docTypesSet = {};
    bookFilteredDocs.forEach(function (d) {
      const t = d.docType || SEED.classifyDocBySymbol(d.symbol, d.summary);
      docTypesSet[t] = (docTypesSet[t] || 0) + 1;
    });
    const docTypes = Object.keys(docTypesSet).sort();

    const thamMuuCount = allScopedDocs.filter(function (d) { return d.book === 'tham_muu'; }).length;
    const vbDiCount = allScopedDocs.filter(function (d) { return d.book === 'van_ban_di'; }).length;

    const staffOptions = buildSmartOfficerOptionsHtml(bookFilteredDocs, 'drafterRaw', ui.docDrafterFilter);
    const defaultExportScope =
      ui.docBookFilter === 'tham_muu'
        ? 'tham_muu'
        : ui.docBookFilter === 'van_ban_di'
        ? 'van_ban_di'
        : 'both_books';

    let html =
      '<div class="page-header">' +
      '<div>' +
      '<h2 class="page-title">Sổ văn bản</h2>' +
      '<p class="page-subtitle">' +
      esc(getDeptName(ui.scopeDeptId)) +
      ' • ' +
      esc(activeRange.label) +
      '</p>' +
      '</div>' +
      '<div class="page-actions">' +
      buildInlinePeriodBarHtml() +
      '<button type="button" class="btn btn-secondary" id="btnExportDocsCsv">' + UI_ICONS.report + ' Xuất báo cáo</button>' +
      '<button type="button" class="btn btn-primary" id="btnOpenNewDoc">+ Vào sổ văn bản</button>' +
      '</div>' +
      '</div>';

    // 5 Thẻ KPI bấm để lọc trực tiếp
    html += buildFiveKpiCardsHtml(kpis, ui.docKpiFilter);

    // Thanh chuyển đổi 2 Sổ văn bản + Việc của tôi gọn trên 1 hàng
    html +=
      '<div class="top-controls-row">' +
      '<div class="book-tabs">' +
      '<button type="button" class="book-tab' +
      (ui.docBookFilter === 'all' ? ' active' : '') +
      '" data-book="all">Tất cả (' +
      allScopedDocs.length +
      ')</button>' +
      '<button type="button" class="book-tab' +
      (ui.docBookFilter === 'tham_muu' ? ' active' : '') +
      '" data-book="tham_muu">Sổ tham mưu (' +
      thamMuuCount +
      ')</button>' +
      '<button type="button" class="book-tab' +
      (ui.docBookFilter === 'van_ban_di' ? ' active' : '') +
      '" data-book="van_ban_di">Sổ VB đi (' +
      vbDiCount +
      ')</button>' +
      '</div>' +
      '<button type="button" class="my-task-toggle' +
      (ui.onlyMyTasks ? ' active' : '') +
      '" id="btnToggleMyDocs">' +
      UI_ICONS.star +
      ' Của tôi' +
      (!isAdmin(ui.currentUser) ? ' (' + myDocsInScopeCount + ')' : '') +
      '</button>' +
      '</div>';

    // Khung bộ lọc & Danh sách văn bản
    html +=
      '<div class="panel">' +
      '<div class="filter-toolbar">' +
      '<div class="search-input-wrap">' +
      '<span class="search-icon">' + UI_ICONS.search + '</span>' +
      '<input type="text" id="docSearchInput" class="form-control" placeholder="Tìm số/ký hiệu, trích yếu, cán bộ..." value="' +
      esc(ui.docSearch) +
      '">' +
      '</div>' +
      '<select id="docTypeSelect" class="form-control filter-select">' +
      '<option value="all">Loại văn bản (Tất cả)</option>' +
      docTypes
        .map(function (t) {
          return (
            '<option value="' +
            esc(t) +
            '"' +
            (ui.docTypeFilter === t ? ' selected' : '') +
            '>' +
            esc(t) +
            ' (' +
            docTypesSet[t] +
            ')</option>'
          );
        })
        .join('') +
      '</select>' +
      '<select id="docDrafterSelect" class="form-control filter-select">' +
      '<option value="all">Người tham mưu (Tất cả)</option>' +
      staffOptions +
      '</select>' +
      (ui.docKpiFilter !== 'all' || ui.docTypeFilter !== 'all' || ui.docDrafterFilter !== 'all' || ui.docSearch || ui.onlyMyTasks
        ? '<button type="button" class="btn btn-sm btn-secondary" id="btnResetDocFilters">✕ Xóa lọc</button>'
        : '') +
      '</div>' +
      renderDocListHtml(filteredDocs, { paginate: true }) +
      '</div>';

    container.innerHTML = html;
    bindInlinePeriodBarEvents();

    // Bind events
    container.querySelectorAll('.book-tab[data-book]').forEach(function (tab) {
      tab.addEventListener('click', function () {
        ui.docBookFilter = tab.getAttribute('data-book');
        ui.docPageLimit = 30;
        renderDocumentsView(container);
      });
    });

    container.querySelectorAll('[data-kpi-filter]').forEach(function (card) {
      card.addEventListener('click', function () {
        const key = card.getAttribute('data-kpi-filter');
        ui.docKpiFilter = ui.docKpiFilter === key && key !== 'all' ? 'all' : key;
        ui.docPageLimit = 30;
        renderDocumentsView(container);
      });
    });

    document.getElementById('btnToggleMyDocs').addEventListener('click', function () {
      ui.onlyMyTasks = !ui.onlyMyTasks;
      ui.docPageLimit = 30;
      renderDocumentsView(container);
    });

    const searchInput = document.getElementById('docSearchInput');
    searchInput.addEventListener('input', function (e) {
      ui.docSearch = e.target.value;
      ui.docPageLimit = 30;
      const pos = e.target.selectionStart;
      renderDocumentsView(container);
      const newInput = document.getElementById('docSearchInput');
      if (newInput) {
        newInput.focus();
        try { newInput.setSelectionRange(pos, pos); } catch (_) {}
      }
    });

    document.getElementById('docTypeSelect').addEventListener('change', function (e) {
      ui.docTypeFilter = e.target.value;
      ui.docPageLimit = 30;
      renderDocumentsView(container);
    });

    document.getElementById('docDrafterSelect').addEventListener('change', function (e) {
      ui.docDrafterFilter = e.target.value;
      ui.docPageLimit = 30;
      renderDocumentsView(container);
    });

    const resetBtn = document.getElementById('btnResetDocFilters');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        ui.docKpiFilter = 'all';
        ui.docTypeFilter = 'all';
        ui.docDrafterFilter = 'all';
        ui.docSearch = '';
        ui.onlyMyTasks = false;
        ui.docPageLimit = 30;
        renderDocumentsView(container);
      });
    }

    document.getElementById('btnOpenNewDoc').addEventListener('click', function () {
      openDocModal(null);
    });

    document.getElementById('btnExportDocsCsv').addEventListener('click', function () {
      openReportExportModal(defaultExportScope);
    });

    bindDocRowEvents(container);
  }

  function renderStatusBadgeHtml(doc) {
    const overdue = isDocOverdue(doc);
    let cls = 'badge-todo';
    if (doc.status === 'Đang xử lý') cls = 'badge-doing';
    else if (doc.status === 'Đã xử lý') cls = 'badge-done';

    let html = '<span class="badge-status ' + cls + '">' + esc(doc.status) + '</span>';
    if (overdue) {
      html += ' <span class="badge-status badge-overdue">Quá hạn</span>';
    }
    return html;
  }

  function renderDocListHtml(docs, opts) {
    const options = opts || {};
    if (!docs || docs.length === 0) {
      return (
        '<div style="padding:32px 20px;text-align:center;color:var(--text-muted)">' +
        'Không có văn bản nào khớp bộ lọc hiện tại.' +
        '</div>'
      );
    }

    const totalCount = docs.length;
    const limit = options.paginate
      ? (ui.docPageLimit || 30)
      : (options.compactLimit || totalCount);
    const visibleDocs = docs.slice(0, limit);

    let tableRows = '';
    let mobileCards = '';

    visibleDocs.forEach(function (d) {
      const docType = d.docType || SEED.classifyDocBySymbol(d.symbol, d.summary);
      const officer = resolveOfficer(d.drafterRaw, d.deptId);
      const overdue = isDocOverdue(d);
      const canFullEdit = canManageDept(ui.currentUser, d.deptId);
      const docRel = getDocRelation(d, ui.currentUser);
      const isMine = !!docRel;
      const canUpdateStatus = canFullEdit || isMine;
      const bookLabel = d.book === 'tham_muu' ? 'Tham mưu' : 'VB đi';
      const urgentHtml =
        d.urgency && d.urgency !== 'Thường'
          ? '<span class="badge-urgent">' + esc(d.urgency) + '</span>'
          : '';
      const mineBadgeHtml =
        docRel === 'drafter'
          ? ' <span class="badge-mine">★ Của tôi</span>'
          : docRel === 'mentioned'
          ? ' <span class="badge-coord">Liên quan</span>'
          : '';

      // Chỉ hiển thị nơi nhận phụ nếu khác mẫu mặc định lặp lại hoặc có ghi chú
      const isDefaultRecip =
        !d.recipient ||
        d.recipient === 'Thanh tra tỉnh Cao Bằng / Lưu VT, NV.IV' ||
        d.recipient === 'Lãnh đạo Thanh tra tỉnh';
      const metaSubParts = [];
      if (!isDefaultRecip) metaSubParts.push('Nơi nhận: ' + esc(d.recipient));
      if (d.note) metaSubParts.push('<em>' + esc(d.note) + '</em>');
      const metaSubHtml = metaSubParts.length
        ? '<div class="doc-meta-sub">' + metaSubParts.join(' • ') + '</div>'
        : '';

      // Chỉ hiện dòng Hạn nếu khác Ngày ban hành hoặc bị quá hạn (giảm rối mắt)
      const showDeadlineLine = overdue || (d.deadline && d.deadline !== d.issueDate);
      const dateColHtml =
        '<div>' +
        formatDateVN(d.issueDate) +
        '</div>' +
        (showDeadlineLine
          ? '<div style="font-size:11.5px;color:' +
            (overdue ? '#dc2626;font-weight:700' : 'var(--text-muted)') +
            '">Hạn: ' +
            formatDateVN(d.deadline) +
            '</div>'
          : '');

      // Nút chuyển trạng thái gọn 1 chạm
      let quickNextBtn = '';
      if (canUpdateStatus && d.status !== 'Đã xử lý') {
        const nextStatus = d.status === 'Chưa xử lý' ? 'Đang xử lý' : 'Đã xử lý';
        const shortBtnLabel = d.status === 'Chưa xử lý' ? '→ Xử lý' : '✓ Hoàn tất';
        quickNextBtn =
          '<button type="button" class="btn btn-sm btn-secondary" data-doc-advance="' +
          esc(d.id) +
          '" title="Chuyển nhanh sang ' +
          esc(nextStatus) +
          '">' +
          shortBtnLabel +
          '</button>';
      }

      tableRows +=
        '<tr' +
        (isMine ? ' class="row-is-mine"' : '') +
        '>' +
        '<td style="white-space:nowrap">' +
        '<div class="doc-symbol clickable-link" data-doc-detail="' +
        esc(d.id) +
        '" title="Bấm xem chi tiết văn bản">' +
        esc(d.symbol) +
        urgentHtml +
        '</div>' +
        '<div style="margin-top:3px"><span class="doc-type-tag' +
        (docType === 'Công văn' ? ' cong-van' : '') +
        '">' +
        esc(docType) +
        '</span>' +
        (ui.docBookFilter === 'all'
          ? ' <span style="font-size:11px;color:var(--text-muted)">' + esc(bookLabel) + '</span>'
          : '') +
        (ui.scopeDeptId === 'ALL'
          ? ' <span style="font-size:11px;color:var(--text-muted)">(' + esc(d.deptId) + ')</span>'
          : '') +
        '</div>' +
        '</td>' +
        '<td style="min-width:260px">' +
        '<div class="doc-summary-text clickable-link" data-doc-detail="' +
        esc(d.id) +
        '">' +
        esc(d.summary) +
        '</div>' +
        metaSubHtml +
        '</td>' +
        '<td style="white-space:nowrap;font-variant-numeric:tabular-nums">' +
        dateColHtml +
        '</td>' +
        '<td>' +
        '<span class="officer-display">' +
        esc(officer.nameWithPrefix) +
        mineBadgeHtml +
        '</span>' +
        (officer.title ? '<span class="officer-title-sub">' + esc(officer.title) + '</span>' : '') +
        '</td>' +
        '<td>' +
        renderStatusBadgeHtml(d) +
        '</td>' +
        '<td style="text-align:right">' +
        '<div class="row-actions">' +
        quickNextBtn +
        '<button type="button" class="btn btn-chat-tag" data-doc-chat="' +
        esc(d.id) +
        '" title="Gắn văn bản vào phòng Trao đổi">' + UI_ICONS.chat + '</button>' +
        (canFullEdit || isMine
          ? '<button type="button" class="btn btn-sm btn-secondary" data-doc-edit="' +
            esc(d.id) +
            '">Sửa</button>'
          : '') +
        (canFullEdit
          ? '<button type="button" class="btn btn-sm btn-ghost-danger" data-doc-del="' +
            esc(d.id) +
            '" title="Xóa văn bản">✕</button>'
          : '') +
        '</div>' +
        '</td>' +
        '</tr>';

      const cardStateCls = overdue
        ? 'is-overdue'
        : d.status === 'Đang xử lý'
        ? 'is-doing'
        : d.status === 'Chưa xử lý'
        ? 'is-todo'
        : '';

      mobileCards +=
        '<div class="doc-mobile-card ' +
        cardStateCls +
        (isMine ? ' card-is-mine' : '') +
        '">' +
        '<div class="doc-card-top">' +
        '<div><span class="doc-symbol clickable-link" data-doc-detail="' +
        esc(d.id) +
        '">' +
        esc(d.symbol) +
        '</span> ' +
        urgentHtml +
        ' <span class="doc-type-tag' +
        (docType === 'Công văn' ? ' cong-van' : '') +
        '">' +
        esc(docType) +
        '</span>' +
        mineBadgeHtml +
        '</div>' +
        '<div>' +
        renderStatusBadgeHtml(d) +
        '</div>' +
        '</div>' +
        '<div class="doc-card-summary clickable-link" data-doc-detail="' +
        esc(d.id) +
        '">' +
        esc(d.summary) +
        '</div>' +
        '<div class="doc-card-meta">' +
        '<div><strong>Sổ:</strong> ' +
        esc(bookLabel) +
        '</div>' +
        '<div><strong>Ngày:</strong> ' +
        formatDateVN(d.issueDate) +
        '</div>' +
        '<div style="grid-column:span 2"><strong>Tham mưu:</strong> ' +
        esc(officer.fullLabel) +
        '</div>' +
        (showDeadlineLine
          ? '<div style="grid-column:span 2;color:' +
            (overdue ? '#dc2626;font-weight:700' : 'inherit') +
            '"><strong>Hạn xử lý:</strong> ' +
            formatDateVN(d.deadline) +
            '</div>'
          : '') +
        '</div>' +
        '<div class="doc-card-actions">' +
        '<button type="button" class="btn btn-chat-tag" data-doc-chat="' +
        esc(d.id) +
        '">' + UI_ICONS.chat + ' Trao đổi</button>' +
        '<div class="row-actions">' +
        quickNextBtn +
        (canFullEdit || isMine
          ? '<button type="button" class="btn btn-sm btn-secondary" data-doc-edit="' +
            esc(d.id) +
            '">Sửa</button>'
          : '') +
        (canFullEdit
          ? '<button type="button" class="btn btn-sm btn-danger" data-doc-del="' +
            esc(d.id) +
            '">Xóa</button>'
          : '') +
        '</div>' +
        '</div>' +
        '</div>';
    });

    const footerPaginationHtml =
      options.paginate && totalCount > 30
        ? '<div class="list-pagination-bar">' +
          '<span>Đang hiển thị <strong>' +
          visibleDocs.length +
          '</strong> / <strong>' +
          totalCount +
          '</strong> văn bản</span>' +
          '<div class="row-actions">' +
          (visibleDocs.length < totalCount
            ? '<button type="button" class="btn btn-sm btn-secondary" data-doc-more="50">Xem thêm 50</button>' +
              '<button type="button" class="btn btn-sm btn-secondary" data-doc-more="all">Xem tất cả (' +
              totalCount +
              ')</button>'
            : '<button type="button" class="btn btn-sm btn-secondary" data-doc-more="collapse">Thu gọn (30 dòng)</button>') +
          '</div>' +
          '</div>'
        : '';

    return (
      '<div class="table-responsive desktop-table-only">' +
      '<table class="data-table">' +
      '<thead><tr>' +
      '<th>Số / Ký hiệu</th>' +
      '<th>Trích yếu nội dung</th>' +
      '<th>Ngày BH</th>' +
      '<th>Người tham mưu</th>' +
      '<th>Trạng thái</th>' +
      '<th style="text-align:right">Thao tác</th>' +
      '</tr></thead>' +
      '<tbody>' +
      tableRows +
      '</tbody>' +
      '</table>' +
      '</div>' +
      '<div class="mobile-cards-list">' +
      mobileCards +
      '</div>' +
      footerPaginationHtml
    );
  }

  function bindDocRowEvents(rootEl) {
    // Nút Trao đổi -> Gắn thẻ văn bản vào Chat của đúng phòng đó
    rootEl.querySelectorAll('[data-doc-chat]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const docId = btn.getAttribute('data-doc-chat');
        const doc = db.documents.find(function (x) { return x.id === docId; });
        if (!doc) return;
        ui.chatRoomDeptId = doc.deptId;
        ui.chatAttachedDoc = {
          id: doc.id,
          symbol: doc.symbol,
          docType: doc.docType || SEED.classifyDocBySymbol(doc.symbol),
          summary: doc.summary,
          status: doc.status
        };
        switchTab('chat');
        setTimeout(function () {
          const input = document.getElementById('chatMessageInput');
          if (input) input.focus();
        }, 80);
      });
    });

    // Nút Chuyển nhanh tiến độ
    rootEl.querySelectorAll('[data-doc-advance]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const docId = btn.getAttribute('data-doc-advance');
        const doc = db.documents.find(function (x) { return x.id === docId; });
        if (!doc) return;
        doc.status = doc.status === 'Chưa xử lý' ? 'Đang xử lý' : 'Đã xử lý';
        saveAndRender();
        showToast('Đã cập nhật ' + doc.symbol + ' → ' + doc.status);
      });
    });

    // Bấm vào Số hiệu / Trích yếu -> Mở Popup xem chi tiết văn bản đồng bộ giao diện hệ thống
    rootEl.querySelectorAll('[data-doc-detail]').forEach(function (el) {
      el.addEventListener('click', function () {
        const docId = el.getAttribute('data-doc-detail');
        const doc = db.documents.find(function (x) { return x.id === docId; });
        if (doc) openDocDetailModal(doc);
      });
    });

    // Nút Sửa
    rootEl.querySelectorAll('[data-doc-edit]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const docId = btn.getAttribute('data-doc-edit');
        const doc = db.documents.find(function (x) { return x.id === docId; });
        if (doc) openDocModal(doc);
      });
    });

    // Nút Xem thêm / Xem tất cả / Thu gọn danh sách văn bản
    rootEl.querySelectorAll('[data-doc-more]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const action = btn.getAttribute('data-doc-more');
        if (action === 'all') ui.docPageLimit = 9999;
        else if (action === 'collapse') ui.docPageLimit = 30;
        else ui.docPageLimit = (ui.docPageLimit || 30) + (parseInt(action, 10) || 50);
        renderActiveView();
      });
    });

    // Nút Xóa
    rootEl.querySelectorAll('[data-doc-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const docId = btn.getAttribute('data-doc-del');
        const doc = db.documents.find(function (x) { return x.id === docId; });
        if (!doc) return;
        if (!canManageDept(ui.currentUser, doc.deptId)) {
          showToast('Bạn không có quyền xóa văn bản này.', 'error');
          return;
        }
        openConfirmModal({
          title: 'Xóa văn bản khỏi sổ',
          message: 'Bạn có chắc chắn muốn xóa văn bản số <strong>' + esc(doc.symbol) + '</strong> khỏi sổ văn bản không?',
          confirmLabel: 'Xóa văn bản',
          danger: true,
          onConfirm: function () {
            db.documents = db.documents.filter(function (x) { return x.id !== docId; });
            saveAndRender();
            showToast('Đã xóa văn bản ' + doc.symbol);
          }
        });
      });
    });
  }

  function openDocModal(existingDoc) {
    const isEdit = !!existingDoc;
    const targetDeptId = existingDoc
      ? existingDoc.deptId
      : ui.scopeDeptId === 'ALL'
      ? 'NV.IV'
      : ui.scopeDeptId;

    const canAssignAnyone = canManageDept(ui.currentUser, targetDeptId);
    const deptUsers = db.users.filter(function (u) {
      return u.deptId === targetDeptId && u.active !== false;
    });

    const curResolved = existingDoc ? resolveOfficer(existingDoc.drafterRaw, targetDeptId) : null;
    const selectedUserId = curResolved && curResolved.user
      ? curResolved.user.id
      : ui.currentUser.id;

    const defaultBook = existingDoc
      ? existingDoc.book
      : ui.docBookFilter === 'van_ban_di'
      ? 'van_ban_di'
      : 'tham_muu';

    function suggestNextSymbol(bookType) {
      let maxNum = 0;
      db.documents.forEach(function (d) {
        if (d.deptId === targetDeptId && d.book === bookType && d.symbol) {
          const m = String(d.symbol).match(/^(\d+)\//);
          if (m) {
            const n = parseInt(m[1], 10);
            if (n > maxNum) maxNum = n;
          }
        }
      });
      const next = maxNum > 0 ? String(maxNum + 1).padStart(bookType === 'van_ban_di' ? 2 : 1, '0') : '01';
      return bookType === 'tham_muu' ? next + '/TTr-' + targetDeptId : next + '/' + targetDeptId;
    }

    const defaultSymbol = existingDoc
      ? existingDoc.symbol
      : suggestNextSymbol(defaultBook);

    const initialType = SEED.classifyDocBySymbol(defaultSymbol, existingDoc ? existingDoc.summary : '');

    const staffSelectHtml = canAssignAnyone
      ? (deptUsers.length > 0
          ? '<select id="modalDocDrafter" class="form-control">' +
            deptUsers
              .map(function (u) {
                return (
                  '<option value="' +
                  esc(u.id) +
                  '"' +
                  (u.id === selectedUserId ? ' selected' : '') +
                  '>Đ/c ' +
                  esc(u.fullName) +
                  ' – ' +
                  esc(u.title) +
                  '</option>'
                );
              })
              .join('') +
            '</select>'
          : '<input type="text" id="modalDocDrafter" class="form-control" value="' +
            esc(existingDoc ? existingDoc.drafterRaw || '' : '') +
            '" placeholder="Nhập tên cán bộ tham mưu">')
      : '<input type="text" class="form-control" disabled value="Đ/c ' +
        esc(ui.currentUser.fullName) +
        ' – ' +
        esc(ui.currentUser.title) +
        '">' +
        '<input type="hidden" id="modalDocDrafter" value="' +
        esc(ui.currentUser.id) +
        '">';

    const bodyHtml =
      '<div id="modalLeaveConflictAlert" class="hidden"></div>' +
      '<div class="form-grid-2">' +
      '<div class="form-group">' +
      '<label class="form-label">Phân loại Sổ văn bản</label>' +
      '<select id="modalDocBook" class="form-control">' +
      '<option value="tham_muu"' +
      (defaultBook === 'tham_muu' ? ' selected' : '') +
      '>Sổ văn bản tham mưu (Trình Lãnh đạo tỉnh/TTr)</option>' +
      '<option value="van_ban_di"' +
      (defaultBook === 'van_ban_di' ? ' selected' : '') +
      '>Sổ văn bản đi của phòng (' +
      esc(targetDeptId) +
      ')</option>' +
      '</select>' +
      '</div>' +
      '<div class="form-group">' +
      '<label class="form-label">Số / Ký hiệu văn bản *</label>' +
      '<input type="text" id="modalDocSymbol" class="form-control" value="' +
      esc(defaultSymbol) +
      '" placeholder="VD: 475/TTr-NV.IV hoặc 468/KL-TTr">' +
      '<div class="modal-auto-pill">Phân loại tự động: <strong id="modalAutoTypePreview">' +
      esc(initialType) +
      '</strong></div>' +
      '</div>' +
      '</div>' +
      '<div class="form-group">' +
      '<label class="form-label">Trích yếu nội dung văn bản *</label>' +
      '<textarea id="modalDocSummary" class="form-control" rows="3" placeholder="Nhập trích yếu nội dung văn bản...">' +
      esc(existingDoc ? existingDoc.summary : '') +
      '</textarea>' +
      '</div>' +
      '<div class="form-grid-2">' +
      '<div class="form-group">' +
      '<label class="form-label">Người tham mưu / Xử lý</label>' +
      staffSelectHtml +
      '</div>' +
      '<div class="form-group">' +
      '<label class="form-label">Độ khẩn</label>' +
      '<select id="modalDocUrgency" class="form-control">' +
      ['Thường', 'Khẩn', 'Thượng khẩn', 'Hỏa tốc']
        .map(function (u) {
          const sel = existingDoc && existingDoc.urgency === u ? ' selected' : '';
          return '<option value="' + u + '"' + sel + '>' + u + '</option>';
        })
        .join('') +
      '</select>' +
      '</div>' +
      '</div>' +
      '<div class="form-grid-2">' +
      '<div class="form-group">' +
      '<label class="form-label">Ngày văn bản / Giao việc</label>' +
      '<input type="date" id="modalDocIssueDate" class="form-control" value="' +
      esc(existingDoc ? existingDoc.issueDate : getTodayISO()) +
      '">' +
      '</div>' +
      '<div class="form-group">' +
      '<label class="form-label">Hạn xử lý hoàn thành</label>' +
      '<input type="date" id="modalDocDeadline" class="form-control" value="' +
      esc(existingDoc ? existingDoc.deadline : getTodayISO()) +
      '">' +
      '</div>' +
      '</div>' +
      '<div class="form-grid-2">' +
      '<div class="form-group">' +
      '<label class="form-label">Nơi nhận</label>' +
      '<input type="text" id="modalDocRecipient" class="form-control" value="' +
      esc(existingDoc ? existingDoc.recipient : 'Lãnh đạo Thanh tra tỉnh') +
      '">' +
      '</div>' +
      '<div class="form-group">' +
      '<label class="form-label">Trạng thái tiến độ</label>' +
      '<select id="modalDocStatus" class="form-control">' +
      ['Chưa xử lý', 'Đang xử lý', 'Đã xử lý']
        .map(function (st) {
          const sel = existingDoc && existingDoc.status === st ? ' selected' : '';
          return '<option value="' + st + '"' + sel + '>' + st + '</option>';
        })
        .join('') +
      '</select>' +
      '</div>' +
      '</div>' +
      '<div class="form-group" style="margin-bottom:0">' +
      '<label class="form-label">Ghi chú / Ý kiến chỉ đạo</label>' +
      '<input type="text" id="modalDocNote" class="form-control" value="' +
      esc(existingDoc ? existingDoc.note || '' : '') +
      '" placeholder="Ghi chú tiến độ hoặc bút phê giao việc...">' +
      '</div>';

    const footerHtml =
      '<button type="button" class="btn btn-secondary" id="modalDocCancel">Hủy</button>' +
      '<button type="button" class="btn btn-primary" id="modalDocSave">' +
      (isEdit ? 'Lưu cập nhật' : 'Lưu vào sổ') +
      '</button>';

    openModal(
      isEdit ? 'Cập nhật / Điều chuyển văn bản' : 'Vào sổ & Giao xử lý văn bản mới',
      bodyHtml,
      footerHtml,
      { icon: 'doc', subtitle: 'Sổ văn bản • ' + getDeptName(targetDeptId) }
    );

    const symInput = document.getElementById('modalDocSymbol');
    const summaryInputEl = document.getElementById('modalDocSummary');
    const bookSelectEl = document.getElementById('modalDocBook');
    const previewEl = document.getElementById('modalAutoTypePreview');
    const drafterEl = document.getElementById('modalDocDrafter');
    const issueEl = document.getElementById('modalDocIssueDate');
    const deadlineEl = document.getElementById('modalDocDeadline');
    const conflictAlertEl = document.getElementById('modalLeaveConflictAlert');

    function updateTypePreview() {
      previewEl.textContent = SEED.classifyDocBySymbol(symInput.value, summaryInputEl.value);
    }
    symInput.addEventListener('input', updateTypePreview);
    summaryInputEl.addEventListener('input', updateTypePreview);
    if (!isEdit) {
      bookSelectEl.addEventListener('change', function () {
        symInput.value = suggestNextSymbol(bookSelectEl.value);
        updateTypePreview();
      });
    }

    // Kiểm tra xung đột lịch nghỉ phép của người được giao việc ngay thời gian thực
    function refreshLeaveWarning() {
      const uid = drafterEl.value;
      const conflict = checkOfficerLeaveConflict(uid, issueEl.value, deadlineEl.value);
      if (conflict) {
        const u = db.users.find(function (x) { return x.id === uid; });
        const meta = getLeaveTypeMeta(conflict.leaveType);
        conflictAlertEl.className = 'alert-box alert-warning';
        conflictAlertEl.innerHTML =
          '<div><strong>⚠️ Cảnh báo quân số nghỉ phép:</strong> Đ/c <strong>' +
          esc(u ? u.fullName : uid) +
          '</strong> có lịch <strong>' +
          esc(meta.label) +
          ' (' +
          esc(conflict.status) +
          ')</strong> từ <strong>' +
          formatDateVN(conflict.startDate) +
          '</strong> đến <strong>' +
          formatDateVN(conflict.endDate) +
          '</strong>. Trưởng phòng lưu ý cân nhắc nhân sự thay thế nếu văn bản gấp!</div>';
      } else {
        conflictAlertEl.className = 'hidden';
        conflictAlertEl.innerHTML = '';
      }
    }

    drafterEl.addEventListener('change', refreshLeaveWarning);
    issueEl.addEventListener('change', refreshLeaveWarning);
    deadlineEl.addEventListener('change', refreshLeaveWarning);
    refreshLeaveWarning();

    document.getElementById('modalDocCancel').addEventListener('click', closeModal);
    document.getElementById('modalDocSave').addEventListener('click', function () {
      const symbol = symInput.value.trim();
      const summary = document.getElementById('modalDocSummary').value.trim();
      if (!symbol || !summary) {
        showToast('Vui lòng nhập đầy đủ Số/Ký hiệu và Trích yếu văn bản.', 'error');
        return;
      }

      const chosenUser = db.users.find(function (u) { return u.id === drafterEl.value; });
      const drafterShort = chosenUser
        ? (chosenUser.shortNames && chosenUser.shortNames[0]) || chosenUser.fullName
        : drafterEl.value;

      const payload = {
        id: existingDoc ? existingDoc.id : 'doc_' + Date.now(),
        deptId: targetDeptId,
        book: document.getElementById('modalDocBook').value,
        symbol: symbol,
        docType: SEED.classifyDocBySymbol(symbol),
        issueDate: issueEl.value || getTodayISO(),
        deadline: deadlineEl.value || getTodayISO(),
        summary: summary,
        recipient: document.getElementById('modalDocRecipient').value.trim(),
        drafterRaw: drafterShort,
        urgency: document.getElementById('modalDocUrgency').value,
        status: document.getElementById('modalDocStatus').value,
        note: document.getElementById('modalDocNote').value.trim()
      };

      if (isEdit) {
        db.documents = db.documents.map(function (d) {
          return d.id === existingDoc.id ? payload : d;
        });
      } else {
        db.documents.unshift(payload);
      }

      closeModal();
      saveAndRender();
      showToast((isEdit ? 'Đã cập nhật ' : 'Đã thêm mới ') + payload.symbol + ' (' + payload.docType + ')');
    });
  }

  function openDocDetailModal(doc) {
    if (!doc) return;
    const docType = doc.docType || SEED.classifyDocBySymbol(doc.symbol, doc.summary);
    const officer = resolveOfficer(doc.drafterRaw, doc.deptId);
    const overdue = isDocOverdue(doc);
    const docRel = getDocRelation(doc, ui.currentUser);
    const canEdit = canManageDept(ui.currentUser, doc.deptId) || !!docRel;
    const bookLabel = doc.book === 'tham_muu' ? 'Sổ văn bản tham mưu' : 'Sổ theo dõi văn bản đi';

    const bodyHtml =
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px">' +
      '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
      '<span class="doc-symbol" style="font-size:14.5px">' +
      esc(doc.symbol) +
      '</span>' +
      '<span class="doc-type-tag">' +
      esc(docType) +
      '</span>' +
      (doc.urgency && doc.urgency !== 'Thường' ? '<span class="badge-urgent">' + esc(doc.urgency) + '</span>' : '') +
      (docRel ? '<span class="badge-mine">★ Liên quan đến tôi</span>' : '') +
      '</div>' +
      '<div>' +
      renderStatusBadgeHtml(doc) +
      '</div>' +
      '</div>' +
      '<div class="modal-detail-summary">' +
      esc(doc.summary) +
      '</div>' +
      '<div class="modal-detail-grid">' +
      '<div class="modal-detail-item"><div class="modal-detail-label">Loại sổ &amp; Đơn vị</div><div class="modal-detail-val">' +
      esc(bookLabel) +
      ' • ' +
      esc(getDeptName(doc.deptId)) +
      '</div></div>' +
      '<div class="modal-detail-item"><div class="modal-detail-label">Người tham mưu</div><div class="modal-detail-val">' +
      esc(officer.fullLabel) +
      '</div></div>' +
      '<div class="modal-detail-item"><div class="modal-detail-label">Ngày ban hành</div><div class="modal-detail-val">' +
      formatDateVN(doc.issueDate) +
      '</div></div>' +
      '<div class="modal-detail-item"><div class="modal-detail-label">Hạn xử lý</div><div class="modal-detail-val" style="color:' +
      (overdue ? 'var(--danger)' : 'inherit') +
      '">' +
      formatDateVN(doc.deadline) +
      (overdue ? ' (Quá hạn)' : '') +
      '</div></div>' +
      '<div class="modal-detail-item span-2"><div class="modal-detail-label">Nơi nhận</div><div class="modal-detail-val">' +
      esc(doc.recipient || '—') +
      '</div></div>' +
      (doc.note
        ? '<div class="modal-detail-item span-2"><div class="modal-detail-label">Ghi chú / Ý kiến chỉ đạo</div><div class="modal-detail-val">' +
          esc(doc.note) +
          '</div></div>'
        : '') +
      '</div>';

    const footerHtml =
      '<button type="button" class="btn btn-chat-tag" id="detDocChatBtn">' +
      UI_ICONS.chat +
      ' Trao đổi nội bộ</button>' +
      (canEdit && doc.status !== 'Đã xử lý'
        ? '<button type="button" class="btn btn-secondary" id="detDocAdvanceBtn">' +
          (doc.status === 'Chưa xử lý' ? '→ Chuyển Đang xử lý' : '✓ Đánh dấu Hoàn tất') +
          '</button>'
        : '') +
      (canEdit
        ? '<button type="button" class="btn btn-primary" id="detDocEditBtn">Chỉnh sửa</button>'
        : '') +
      '<button type="button" class="btn btn-secondary" id="detDocCloseBtn">Đóng</button>';

    openModal('Thông tin chi tiết văn bản', bodyHtml, footerHtml, {
      icon: 'doc',
      subtitle: bookLabel + ' • ' + getDeptName(doc.deptId)
    });

    document.getElementById('detDocCloseBtn').addEventListener('click', closeModal);
    document.getElementById('detDocChatBtn').addEventListener('click', function () {
      closeModal();
      ui.chatRoomDeptId = doc.deptId;
      ui.chatAttachedDoc = {
        id: doc.id,
        symbol: doc.symbol,
        docType: docType,
        summary: doc.summary,
        status: doc.status
      };
      switchTab('chat');
    });
    const advBtn = document.getElementById('detDocAdvanceBtn');
    if (advBtn) {
      advBtn.addEventListener('click', function () {
        doc.status = doc.status === 'Chưa xử lý' ? 'Đang xử lý' : 'Đã xử lý';
        closeModal();
        saveAndRender();
        showToast('Đã cập nhật ' + doc.symbol + ' → ' + doc.status);
      });
    }
    const editBtn = document.getElementById('detDocEditBtn');
    if (editBtn) {
      editBtn.addEventListener('click', function () {
        openDocModal(doc);
      });
    }
  }

  function exportDocsToCsv(docs) {
    const deptLabel = getDeptName(ui.scopeDeptId);
    const fileTag = (ui.scopeDeptId === 'ALL' ? 'ToanCoQuan' : ui.scopeDeptId).replace(/[^A-Za-z0-9_-]/g, '_');

    if (window.XLSX) {
      const aoa = [
        ['THANH TRA TỈNH CAO BẰNG'],
        [deptLabel.toUpperCase()],
        ['SỔ THỐNG KÊ VĂN BẢN THAM MƯU & VĂN BẢN ĐI (Ngày xuất: ' + formatDateVN(getTodayISO()) + ')'],
        [],
        ['STT', 'Số / Ký hiệu', 'Loại văn bản', 'Loại sổ', 'Đơn vị', 'Ngày ban hành', 'Hạn xử lý', 'Trích yếu nội dung', 'Nơi nhận', 'Cán bộ tham mưu', 'Chức danh', 'Độ khẩn', 'Trạng thái', 'Ghi chú']
      ];
      docs.forEach(function (d, idx) {
        const off = resolveOfficer(d.drafterRaw, d.deptId);
        aoa.push([
          idx + 1,
          d.symbol || '',
          d.docType || SEED.classifyDocBySymbol(d.symbol),
          d.book === 'tham_muu' ? 'Sổ văn bản tham mưu' : 'Sổ văn bản đi của phòng',
          getDeptName(d.deptId),
          formatDateVN(d.issueDate),
          formatDateVN(d.deadline),
          d.summary || '',
          d.recipient || '',
          off.nameWithPrefix,
          off.title,
          d.urgency || 'Thường',
          d.status || '',
          d.note || ''
        ]);
      });
      const ws = window.XLSX.utils.aoa_to_sheet(aoa);
      ws['!cols'] = [
        { wch: 6 }, { wch: 16 }, { wch: 15 }, { wch: 22 }, { wch: 20 },
        { wch: 13 }, { wch: 13 }, { wch: 48 }, { wch: 26 }, { wch: 24 },
        { wch: 20 }, { wch: 12 }, { wch: 15 }, { wch: 28 }
      ];
      const wb = window.XLSX.utils.book_new();
      window.XLSX.utils.book_append_sheet(wb, ws, 'So_Van_Ban');
      window.XLSX.writeFile(wb, 'So_Van_Ban_' + fileTag + '_' + getTodayISO() + '.xlsx');
      showToast('Đã xuất tệp Excel (.xlsx) gồm ' + docs.length + ' văn bản!');
      return;
    }

    const headers = ['STT', 'Số/Ký hiệu', 'Loại văn bản', 'Sổ', 'Phòng', 'Ngày ban hành', 'Hạn xử lý', 'Trích yếu', 'Người tham mưu', 'Chức danh', 'Trạng thái'];
    const rows = docs.map(function (d, idx) {
      const off = resolveOfficer(d.drafterRaw, d.deptId);
      const cols = [
        idx + 1,
        d.symbol,
        d.docType || SEED.classifyDocBySymbol(d.symbol),
        d.book === 'tham_muu' ? 'Sổ tham mưu' : 'Sổ VB đi phòng',
        d.deptId,
        d.issueDate,
        d.deadline,
        d.summary,
        off.nameWithPrefix,
        off.title,
        d.status
      ];
      return cols.map(function (c) { return '"' + String(c || '').replace(/"/g, '""') + '"'; }).join(',');
    });
    const csvContent = '\uFEFF' + headers.join(',') + '\n' + rows.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'So_Van_Ban_' + fileTag + '_' + getTodayISO() + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Đã xuất tệp Excel CSV (' + docs.length + ' văn bản)');
  }

  /* ========================================================================
     3. PHÂN CÔNG & QUẢN LÝ CÔNG VIỆC CỦA PHÒNG (THÊM MỚI, NHẬP/XUẤT EXCEL, KANBAN)
     ======================================================================== */

  function computeTaskKpis(tasks) {
    let todo = 0;
    let doing = 0;
    let done = 0;
    let overdue = 0;
    tasks.forEach(function (t) {
      if (t.status === 'Chưa xử lý') todo++;
      else if (t.status === 'Đang xử lý') doing++;
      else if (t.status === 'Đã xử lý') done++;
      if (isTaskOverdue(t)) overdue++;
    });
    return { total: tasks.length, todo: todo, doing: doing, done: done, overdue: overdue };
  }

  function renderTasksView(container) {
    const activeRange = getActiveUiPeriodRange();
    const allTasks = getScopedTasks().filter(function (t) {
      if (ui.onlyMyTasks && !isTaskMine(t, ui.currentUser)) return false;
      if (!isSpanOverlappingRange(t.startDate, t.deadline, activeRange)) return false;
      return true;
    });

    const kpis = computeTaskKpis(allTasks);

    const filteredTasks = allTasks
      .filter(function (t) {
        if (ui.taskKpiFilter === 'todo' && t.status !== 'Chưa xử lý') return false;
        if (ui.taskKpiFilter === 'doing' && t.status !== 'Đang xử lý') return false;
        if (ui.taskKpiFilter === 'done' && t.status !== 'Đã xử lý') return false;
        if (ui.taskKpiFilter === 'overdue' && !isTaskOverdue(t)) return false;
        if (ui.taskCategoryFilter !== 'all' && t.category !== ui.taskCategoryFilter) return false;
        if (ui.taskAssigneeFilter !== 'all') {
          const raw = String(t.assigneeRaw || '').trim();
          if (ui.taskAssigneeFilter === '__EMPTY__') {
            if (raw !== '') return false;
          } else {
            const res = resolveOfficer(raw, t.deptId);
            const uid = res.user ? res.user.id : raw;
            if (uid !== ui.taskAssigneeFilter) return false;
          }
        }
        if (ui.taskSearch.trim()) {
          const q = ui.taskSearch.trim().toLowerCase();
          const res = resolveOfficer(t.assigneeRaw, t.deptId);
          const hay = (
            (t.code || '') +
            ' ' +
            (t.title || '') +
            ' ' +
            (t.category || '') +
            ' ' +
            res.fullLabel +
            ' ' +
            (t.coordinators || '') +
            ' ' +
            (t.resultNote || '')
          ).toLowerCase();
          if (hay.indexOf(q) === -1) return false;
        }
        return true;
      })
      .sort(function (a, b) {
        // Ưu tiên công việc liên quan đến người đang đăng nhập hiển thị lên trước tiên (Chủ trì -> Phối hợp -> Còn lại)
        const relA = getTaskRelation(a, ui.currentUser);
        const relB = getTaskRelation(b, ui.currentUser);
        const rankA = relA === 'lead' ? 0 : relA === 'coord' ? 1 : 2;
        const rankB = relB === 'lead' ? 0 : relB === 'coord' ? 1 : 2;
        if (rankA !== rankB) return rankA - rankB;

        const aDone = a.status === 'Đã xử lý' ? 1 : 0;
        const bDone = b.status === 'Đã xử lý' ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        return String(a.deadline || '9999').localeCompare(String(b.deadline || '9999'));
      });

    const myTasksInScopeCount = getScopedTasks().filter(function (t) {
      return isTaskMine(t, ui.currentUser) && isSpanOverlappingRange(t.startDate, t.deadline, activeRange);
    }).length;

    const staffOptions = buildSmartOfficerOptionsHtml(allTasks, 'assigneeRaw', ui.taskAssigneeFilter);

    const catOptions = (SEED.LOAI_CONG_VIEC || [])
      .map(function (c) {
        return (
          '<option value="' +
          esc(c) +
          '"' +
          (ui.taskCategoryFilter === c ? ' selected' : '') +
          '>' +
          esc(c) +
          '</option>'
        );
      })
      .join('');

    let html =
      '<div class="page-header">' +
      '<div>' +
      '<h2 class="page-title">Phân công công việc</h2>' +
      '<p class="page-subtitle">' +
      esc(getDeptName(ui.scopeDeptId)) +
      ' • ' +
      esc(activeRange.label) +
      '</p>' +
      '</div>' +
      '<div class="page-actions">' +
      buildInlinePeriodBarHtml() +
      '<label class="btn btn-secondary" style="cursor:pointer" title="Nhập danh sách công việc từ tệp Excel (.xlsx, .csv)">Nhập Excel<input type="file" id="inputImportTasksExcel" accept=".xlsx,.xls,.csv" class="hidden"></label>' +
      '<button type="button" class="btn btn-secondary" id="btnExportTasksExcel">' + UI_ICONS.report + ' Xuất báo cáo</button>' +
      '<button type="button" class="btn btn-primary" id="btnOpenNewTask">+ Giao việc mới</button>' +
      '</div>' +
      '</div>';

    // 5 thẻ KPI công việc
    const doneTaskPct = kpis.total > 0 ? Math.round((kpis.done / kpis.total) * 100) + '% hoàn thành' : '0 đầu việc';
    const kpiItems = [
      { key: 'all', cls: '', label: 'Tổng công việc', val: kpis.total, foot: doneTaskPct },
      { key: 'todo', cls: 'kpi-todo', label: 'Chưa xử lý', val: kpis.todo, foot: 'Chờ triển khai' },
      { key: 'doing', cls: 'kpi-doing', label: 'Đang xử lý', val: kpis.doing, foot: 'Đang thực hiện' },
      { key: 'done', cls: 'kpi-done', label: 'Hoàn thành', val: kpis.done, foot: 'Đã kết thúc' },
      { key: 'overdue', cls: 'kpi-overdue', label: 'Quá hạn', val: kpis.overdue, foot: kpis.overdue > 0 ? 'Cần đôn đốc ngay' : 'Đúng hạn' }
    ];
    html +=
      '<div class="kpi-grid-5">' +
      kpiItems
        .map(function (it) {
          const isAct = ui.taskKpiFilter === it.key ? ' active-filter' : '';
          return (
            '<button type="button" class="kpi-card clickable ' +
            it.cls +
            isAct +
            '" data-task-kpi="' +
            it.key +
            '">' +
            '<div class="kpi-label"><span>' +
            esc(it.label) +
            '</span></div>' +
            '<div class="kpi-value">' +
            it.val +
            '</div>' +
            '<div class="kpi-foot">' +
            esc(it.foot) +
            '</div>' +
            '</button>'
          );
        })
        .join('') +
      '</div>';

    // Thanh chuyển đổi chế độ xem (Danh sách vs Kanban 3 cột) + Việc của tôi
    html +=
      '<div class="top-controls-row">' +
      '<div class="book-tabs">' +
      '<button type="button" class="book-tab' +
      (ui.taskViewMode === 'list' ? ' active' : '') +
      '" data-task-view="list">' + UI_ICONS.list + ' Danh sách (' +
      filteredTasks.length +
      ')</button>' +
      '<button type="button" class="book-tab' +
      (ui.taskViewMode === 'kanban' ? ' active' : '') +
      '" data-task-view="kanban">' + UI_ICONS.kanban + ' Bảng tiến độ (Kanban)</button>' +
      '</div>' +
      '<button type="button" class="my-task-toggle' +
      (ui.onlyMyTasks ? ' active' : '') +
      '" id="taskMyWorkToggle">' +
      UI_ICONS.star +
      ' Của tôi' +
      (!isAdmin(ui.currentUser) ? ' (' + myTasksInScopeCount + ')' : '') +
      '</button>' +
      '</div>';

    // Thanh lọc tìm kiếm công việc
    const filterBarHtml =
      '<div class="filter-toolbar">' +
      '<div class="search-input-wrap">' +
      '<span class="search-icon">' + UI_ICONS.search + '</span>' +
      '<input type="text" id="taskSearchInput" class="form-control" placeholder="Tìm tên công việc, số văn bản, cán bộ thực hiện..." value="' +
      esc(ui.taskSearch) +
      '">' +
      '</div>' +
      '<select id="taskCategorySelect" class="form-control filter-select">' +
      '<option value="all">Tất cả nhóm nghiệp vụ</option>' +
      catOptions +
      '</select>' +
      '<select id="taskAssigneeSelect" class="form-control filter-select">' +
      '<option value="all">Tất cả cán bộ chủ trì</option>' +
      staffOptions +
      '</select>' +
      (ui.taskKpiFilter !== 'all' || ui.taskCategoryFilter !== 'all' || ui.taskAssigneeFilter !== 'all' || ui.taskSearch || ui.onlyMyTasks
        ? '<button type="button" class="btn btn-sm btn-secondary" id="btnResetTaskFilters">Xóa lọc</button>'
        : '') +
      '</div>';

    if (ui.taskViewMode === 'list') {
      html +=
        '<div class="panel">' +
        filterBarHtml +
        renderTaskTableAndCardsHtml(filteredTasks) +
        '</div>';
    } else {
      html += '<div class="panel" style="margin-bottom:14px">' + filterBarHtml + '</div>';
      html += renderTaskKanbanHtml(filteredTasks);
    }

    container.innerHTML = html;
    bindInlinePeriodBarEvents();

    // Gắn sự kiện
    container.querySelectorAll('[data-task-view]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        ui.taskViewMode = btn.getAttribute('data-task-view');
        renderTasksView(container);
      });
    });

    container.querySelectorAll('[data-task-kpi]').forEach(function (card) {
      card.addEventListener('click', function () {
        const k = card.getAttribute('data-task-kpi');
        ui.taskKpiFilter = ui.taskKpiFilter === k && k !== 'all' ? 'all' : k;
        renderTasksView(container);
      });
    });

    document.getElementById('taskMyWorkToggle').addEventListener('click', function () {
      ui.onlyMyTasks = !ui.onlyMyTasks;
      renderTasksView(container);
    });

    const sInput = document.getElementById('taskSearchInput');
    sInput.addEventListener('input', function (e) {
      ui.taskSearch = e.target.value;
      const pos = e.target.selectionStart;
      renderTasksView(container);
      const next = document.getElementById('taskSearchInput');
      if (next) {
        next.focus();
        try { next.setSelectionRange(pos, pos); } catch (_) {}
      }
    });

    document.getElementById('taskCategorySelect').addEventListener('change', function (e) {
      ui.taskCategoryFilter = e.target.value;
      renderTasksView(container);
    });

    document.getElementById('taskAssigneeSelect').addEventListener('change', function (e) {
      ui.taskAssigneeFilter = e.target.value;
      renderTasksView(container);
    });

    const resetBtn = document.getElementById('btnResetTaskFilters');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        ui.taskKpiFilter = 'all';
        ui.taskCategoryFilter = 'all';
        ui.taskAssigneeFilter = 'all';
        ui.taskSearch = '';
        ui.onlyMyTasks = false;
        renderTasksView(container);
      });
    }

    document.getElementById('btnOpenNewTask').addEventListener('click', function () {
      openTaskModal(null);
    });

    document.getElementById('btnExportTasksExcel').addEventListener('click', function () {
      openReportExportModal('tasks');
    });

    document.getElementById('inputImportTasksExcel').addEventListener('change', handleImportTasksExcel);

    bindTaskRowEvents(container);
  }

  function renderTaskTableAndCardsHtml(tasks) {
    if (!tasks || tasks.length === 0) {
      return (
        '<div style="padding:36px 20px;text-align:center;color:var(--text-muted)">' +
        'Chưa có công việc nào khớp bộ lọc. Bấm <strong>"+ Thêm công việc"</strong> để giao nhiệm vụ mới cho phòng.' +
        '</div>'
      );
    }

    let rows = '';
    let cards = '';

    tasks.forEach(function (t, idx) {
      const off = resolveOfficer(t.assigneeRaw, t.deptId);
      const overdue = isTaskOverdue(t);
      const canFullEdit = canManageDept(ui.currentUser, t.deptId);
      const taskRel = getTaskRelation(t, ui.currentUser);
      const isMine = !!taskRel;
      const canUpdate = canFullEdit || isMine;
      const pct = Math.min(100, Math.max(0, Number(t.progress || (t.status === 'Đã xử lý' ? 100 : 0))));
      const urgentHtml =
        t.priority && t.priority !== 'Thường'
          ? '<span class="badge-urgent">' + esc(t.priority) + '</span>'
          : '';
      const relBadgeHtml =
        taskRel === 'lead'
          ? ' <span class="badge-mine">★ Chủ trì</span>'
          : taskRel === 'coord'
          ? ' <span class="badge-coord">Phối hợp</span>'
          : '';

      let stBadge = '<span class="badge-status badge-todo">Chưa xử lý</span>';
      if (t.status === 'Đang xử lý') stBadge = '<span class="badge-status badge-doing">Đang xử lý</span>';
      else if (t.status === 'Đã xử lý') stBadge = '<span class="badge-status badge-done">Đã xử lý</span>';
      if (overdue) stBadge += ' <span class="badge-status badge-overdue">Quá hạn</span>';

      const nextBtn =
        canUpdate && t.status !== 'Đã xử lý'
          ? '<button type="button" class="btn btn-sm btn-secondary" data-task-advance="' +
            esc(t.id) +
            '">→ ' +
            (t.status === 'Chưa xử lý' ? 'Đang xử lý' : 'Hoàn thành') +
            '</button>'
          : '';

      const progressBarHtml =
        '<div style="min-width:95px">' +
        '<div style="display:flex;justify-content:space-between;font-size:11px;font-weight:700;margin-bottom:3px">' +
        '<span>' + pct + '%</span>' +
        '</div>' +
        '<div style="height:6px;background:#e2e8f0;border-radius:999px;overflow:hidden">' +
        '<div style="height:100%;width:' +
        pct +
        '%;background:' +
        (pct >= 100 ? '#10b981' : overdue ? '#dc2626' : '#3387fd') +
        '"></div>' +
        '</div>' +
        '</div>';

      rows +=
        '<tr' +
        (isMine ? ' class="row-is-mine"' : '') +
        '>' +
        '<td style="text-align:center;font-weight:700;color:var(--text-muted)">' +
        (idx + 1) +
        '</td>' +
        '<td>' +
        '<div class="clickable-link" data-task-detail="' +
        esc(t.id) +
        '" style="font-weight:700;color:var(--text-main);margin-bottom:4px">' +
        (t.code ? '<span class="doc-symbol" style="margin-right:6px">[' + esc(t.code) + ']</span>' : '') +
        esc(t.title) +
        urgentHtml +
        '</div>' +
        '<div style="font-size:11.5px;color:var(--text-muted)">' +
        '<span class="doc-type-tag">' +
        esc(t.category || 'Công việc phòng') +
        '</span>' +
        (t.coordinators ? ' • Phối hợp: ' + esc(t.coordinators) : '') +
        (t.resultNote ? ' • <em>' + esc(t.resultNote) + '</em>' : '') +
        '</div>' +
        '</td>' +
        '<td>' +
        '<span class="officer-display">' +
        esc(off.nameWithPrefix) +
        relBadgeHtml +
        '</span>' +
        '<span class="officer-title-sub">' +
        esc(off.title) +
        '</span>' +
        '</td>' +
        '<td style="white-space:nowrap">' +
        '<div>Giao: ' +
        formatDateVN(t.startDate) +
        '</div>' +
        '<div style="font-size:12px;color:' +
        (overdue ? '#dc2626;font-weight:700' : 'var(--text-muted)') +
        '">Hạn: ' +
        formatDateVN(t.deadline) +
        '</div>' +
        '</td>' +
        '<td>' +
        progressBarHtml +
        '<div style="margin-top:5px">' +
        stBadge +
        '</div>' +
        '</td>' +
        '<td>' +
        '<div class="row-actions">' +
        '<button type="button" class="btn btn-chat-tag" data-task-chat="' +
        esc(t.id) +
        '">' + UI_ICONS.chat + ' Trao đổi</button>' +
        nextBtn +
        (canUpdate
          ? '<button type="button" class="btn btn-sm btn-secondary" data-task-edit="' +
            esc(t.id) +
            '">Sửa</button>'
          : '') +
        (canFullEdit
          ? '<button type="button" class="btn btn-sm btn-danger" data-task-del="' +
            esc(t.id) +
            '">Xóa</button>'
          : '') +
        '</div>' +
        '</td>' +
        '</tr>';

      const cardStateCls = overdue
        ? 'is-overdue'
        : t.status === 'Đang xử lý'
        ? 'is-doing'
        : t.status === 'Chưa xử lý'
        ? 'is-todo'
        : '';

      cards +=
        '<div class="doc-mobile-card ' +
        cardStateCls +
        (isMine ? ' card-is-mine' : '') +
        '">' +
        '<div class="doc-card-top">' +
        '<div>' +
        (t.code ? '<span class="doc-symbol">[' + esc(t.code) + ']</span> ' : '') +
        '<span class="doc-type-tag">' +
        esc(t.category || 'Công việc phòng') +
        '</span>' +
        urgentHtml +
        relBadgeHtml +
        '</div>' +
        '<div>' +
        stBadge +
        '</div>' +
        '</div>' +
        '<div class="doc-card-summary clickable-link" data-task-detail="' +
        esc(t.id) +
        '">' +
        esc(t.title) +
        '</div>' +
        '<div class="doc-card-meta">' +
        '<div style="grid-column:span 2"><strong>Chủ trì:</strong> ' +
        esc(off.fullLabel) +
        '</div>' +
        (t.coordinators ? '<div style="grid-column:span 2"><strong>Phối hợp:</strong> ' + esc(t.coordinators) + '</div>' : '') +
        '<div><strong>Ngày giao:</strong> ' +
        formatDateVN(t.startDate) +
        '</div>' +
        '<div style="color:' +
        (overdue ? '#dc2626;font-weight:700' : 'inherit') +
        '"><strong>Hạn:</strong> ' +
        formatDateVN(t.deadline) +
        '</div>' +
        '<div style="grid-column:span 2"><strong>Tiến độ:</strong> ' +
        pct +
        '%' +
        (t.resultNote ? ' — ' + esc(t.resultNote) : '') +
        '</div>' +
        '</div>' +
        '<div class="doc-card-actions">' +
        '<button type="button" class="btn btn-chat-tag" data-task-chat="' +
        esc(t.id) +
        '">' + UI_ICONS.chat + ' Trao đổi</button>' +
        '<div class="row-actions">' +
        nextBtn +
        (canUpdate
          ? '<button type="button" class="btn btn-sm btn-secondary" data-task-edit="' +
            esc(t.id) +
            '">Sửa</button>'
          : '') +
        (canFullEdit
          ? '<button type="button" class="btn btn-sm btn-danger" data-task-del="' +
            esc(t.id) +
            '">Xóa</button>'
          : '') +
        '</div>' +
        '</div>' +
        '</div>';
    });

    return (
      '<div class="table-responsive desktop-table-only">' +
      '<table class="data-table">' +
      '<thead><tr>' +
      '<th style="width:46px;text-align:center">STT</th>' +
      '<th>Nội dung công việc & Kết quả</th>' +
      '<th>Cán bộ chủ trì</th>' +
      '<th>Thời hạn</th>' +
      '<th>Tiến độ & Trạng thái</th>' +
      '<th>Thao tác</th>' +
      '</tr></thead>' +
      '<tbody>' +
      rows +
      '</tbody></table></div>' +
      '<div class="mobile-cards-list">' +
      cards +
      '</div>'
    );
  }

  function renderTaskKanbanHtml(tasks) {
    const cols = [
      { status: 'Chưa xử lý', title: 'Chưa xử lý', badgeCls: 'badge-todo' },
      { status: 'Đang xử lý', title: 'Đang xử lý', badgeCls: 'badge-doing' },
      { status: 'Đã xử lý', title: 'Đã hoàn thành', badgeCls: 'badge-done' }
    ];

    let html = '<div class="kanban-grid">';
    cols.forEach(function (col) {
      const colTasks = tasks.filter(function (t) { return t.status === col.status; });

      html +=
        '<div class="kanban-col">' +
        '<div class="kanban-col-header">' +
        '<span>' +
        esc(col.title) +
        '</span>' +
        '<span class="badge-status ' +
        col.badgeCls +
        '">' +
        colTasks.length +
        '</span>' +
        '</div>' +
        '<div class="kanban-cards">';

      if (colTasks.length === 0) {
        html += '<div style="padding:20px;text-align:center;color:var(--text-muted);font-size:12.5px">Không có công việc nào</div>';
      } else {
        colTasks.forEach(function (t) {
          const off = resolveOfficer(t.assigneeRaw, t.deptId);
          const overdue = isTaskOverdue(t);
          const taskRel = getTaskRelation(t, ui.currentUser);
          const relBadgeHtml =
            taskRel === 'lead'
              ? '<span class="badge-mine">★ Chủ trì</span>'
              : taskRel === 'coord'
              ? '<span class="badge-coord">Phối hợp</span>'
              : '';
          const conflict =
            t.status !== 'Đã xử lý' && off.user
              ? checkOfficerLeaveConflict(off.user.id, getTodayISO(), getTodayISO())
              : null;

          html +=
            '<div class="kanban-item' +
            (taskRel ? ' kanban-is-mine' : '') +
            '" style="' +
            (overdue ? 'border-left:4px solid #dc2626' : '') +
            '">' +
            '<div style="display:flex;justify-content:space-between;gap:6px;margin-bottom:5px;flex-wrap:wrap">' +
            '<span class="doc-symbol">' +
            esc(t.code || t.category || 'Công việc') +
            '</span>' +
            '<span style="display:inline-flex;align-items:center;gap:4px">' +
            relBadgeHtml +
            (overdue
              ? '<span class="badge-status badge-overdue">Quá hạn</span>'
              : '<span class="doc-type-tag">' + (t.progress || 0) + '%</span>') +
            '</span>' +
            '</div>' +
            '<div class="clickable-link" data-task-detail="' +
            esc(t.id) +
            '" style="font-weight:600;font-size:13px;margin-bottom:8px">' +
            esc(t.title) +
            '</div>' +
            '<div style="font-size:12px;color:var(--text-secondary);margin-bottom:6px">' +
            '<strong>' +
            esc(off.nameWithPrefix) +
            '</strong>' +
            (off.title ? ' <span style="color:var(--text-muted)">(' + esc(off.title) + ')</span>' : '') +
            '</div>' +
            (conflict
              ? '<div style="font-size:11px;background:#fffbeb;color:#b45309;padding:4px 7px;border-radius:6px;margin-bottom:7px;border:1px solid #fde68a">⚠️ Cán bộ đang nghỉ/công tác đến ' +
                formatDateVN(conflict.endDate) +
                '</div>'
              : '') +
            '<div style="display:flex;align-items:center;justify-content:space-between;font-size:11.5px;color:var(--text-muted);padding-top:6px;border-top:1px dashed #e2e8f0">' +
            '<span>Hạn: <strong style="color:' +
            (overdue ? '#dc2626' : 'var(--text-secondary)') +
            '">' +
            formatDateVN(t.deadline) +
            '</strong></span>' +
            '<div class="row-actions">' +
            '<button type="button" class="btn btn-chat-tag" data-task-chat="' +
            esc(t.id) +
            '">' + UI_ICONS.chat + '</button>' +
            (t.status !== 'Đã xử lý' && (canManageDept(ui.currentUser, t.deptId) || isTaskMine(t, ui.currentUser))
              ? '<button type="button" class="btn btn-sm btn-secondary" data-task-advance="' +
                esc(t.id) +
                '">Tiến độ →</button>'
              : '') +
            '<button type="button" class="btn btn-sm btn-secondary" data-task-edit="' +
            esc(t.id) +
            '">Sửa</button>' +
            '</div>' +
            '</div>' +
            '</div>';
        });
      }

      html += '</div></div>';
    });
    html += '</div>';
    return html;
  }

  function bindTaskRowEvents(rootEl) {
    rootEl.querySelectorAll('[data-task-detail]').forEach(function (el) {
      el.addEventListener('click', function () {
        const taskId = el.getAttribute('data-task-detail');
        const task = (db.tasks || []).find(function (x) { return x.id === taskId; });
        if (task) openTaskDetailModal(task);
      });
    });

    rootEl.querySelectorAll('[data-task-chat]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const taskId = btn.getAttribute('data-task-chat');
        const task = (db.tasks || []).find(function (x) { return x.id === taskId; });
        if (!task) return;
        ui.chatRoomDeptId = task.deptId;
        ui.chatAttachedDoc = {
          id: task.id,
          symbol: task.code || 'CÔNG VIỆC PHÒNG',
          docType: task.category || 'Nhiệm vụ',
          summary: task.title,
          status: task.status
        };
        switchTab('chat');
        setTimeout(function () {
          const input = document.getElementById('chatMessageInput');
          if (input) input.focus();
        }, 80);
      });
    });

    rootEl.querySelectorAll('[data-task-advance]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const taskId = btn.getAttribute('data-task-advance');
        const task = (db.tasks || []).find(function (x) { return x.id === taskId; });
        if (!task) return;
        if (task.status === 'Chưa xử lý') {
          task.status = 'Đang xử lý';
          if ((task.progress || 0) < 50) task.progress = 50;
        } else {
          task.status = 'Đã xử lý';
          task.progress = 100;
        }
        saveAndRender();
        showToast('Đã cập nhật tiến độ công việc → ' + task.status + ' (' + task.progress + '%)');
      });
    });

    rootEl.querySelectorAll('[data-task-edit]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const taskId = btn.getAttribute('data-task-edit');
        const task = (db.tasks || []).find(function (x) { return x.id === taskId; });
        if (task) openTaskModal(task);
      });
    });

    rootEl.querySelectorAll('[data-task-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const taskId = btn.getAttribute('data-task-del');
        const task = (db.tasks || []).find(function (x) { return x.id === taskId; });
        if (!task) return;
        if (!canManageDept(ui.currentUser, task.deptId)) {
          showToast('Chỉ Lãnh đạo phòng / Admin mới có quyền xóa đầu việc.', 'error');
          return;
        }
        openConfirmModal({
          title: 'Xóa công việc của phòng',
          message: 'Xác nhận xóa đầu việc: <strong>"' + esc(task.title) + '"</strong> khỏi danh sách công việc?',
          confirmLabel: 'Xóa công việc',
          danger: true,
          onConfirm: function () {
            db.tasks = (db.tasks || []).filter(function (x) { return x.id !== taskId; });
            saveAndRender();
            showToast('Đã xóa công việc khỏi danh sách phòng.');
          }
        });
      });
    });
  }

  function openTaskModal(existingTask) {
    const isEdit = !!existingTask;
    const targetDeptId = existingTask
      ? existingTask.deptId
      : ui.scopeDeptId === 'ALL'
      ? (ui.currentUser.deptId !== 'ALL' ? ui.currentUser.deptId : 'NV.IV')
      : ui.scopeDeptId;

    const canAssignAnyone = canManageDept(ui.currentUser, targetDeptId);
    const deptUsers = db.users.filter(function (u) {
      return u.deptId === targetDeptId && u.active !== false;
    });

    const curResolved = existingTask ? resolveOfficer(existingTask.assigneeRaw, targetDeptId) : null;
    const selectedUserId =
      curResolved && curResolved.user ? curResolved.user.id : ui.currentUser.id;

    const staffSelectHtml = canAssignAnyone
      ? (deptUsers.length > 0
          ? '<select id="modalTaskAssignee" class="form-control">' +
            deptUsers
              .map(function (u) {
                return (
                  '<option value="' +
                  esc(u.id) +
                  '"' +
                  (u.id === selectedUserId ? ' selected' : '') +
                  '>Đ/c ' +
                  esc(u.fullName) +
                  ' – ' +
                  esc(u.title) +
                  '</option>'
                );
              })
              .join('') +
            '</select>'
          : '<input type="text" id="modalTaskAssignee" class="form-control" value="' +
            esc(existingTask ? existingTask.assigneeRaw || '' : '') +
            '" placeholder="Nhập tên cán bộ chủ trì thực hiện">')
      : '<input type="text" class="form-control" disabled value="Đ/c ' +
        esc(ui.currentUser.fullName) +
        ' – ' +
        esc(ui.currentUser.title) +
        '"><input type="hidden" id="modalTaskAssignee" value="' +
        esc(ui.currentUser.id) +
        '">';

    const categories = SEED.LOAI_CONG_VIEC || ['Đoàn thanh tra', 'Tham mưu văn bản', 'Giải quyết KNTC', 'Tổng hợp - Nội vụ phòng'];

    const bodyHtml =
      '<div id="modalTaskLeaveWarning" class="hidden"></div>' +
      '<div class="form-group">' +
      '<label class="form-label">Tên / Nội dung công việc của phòng *</label>' +
      '<textarea id="modalTaskTitle" class="form-control" rows="3" placeholder="Nhập nội dung công việc cần triển khai...">' +
      esc(existingTask ? existingTask.title : '') +
      '</textarea>' +
      '</div>' +
      '<div class="form-grid-2">' +
      '<div class="form-group">' +
      '<label class="form-label">Nhóm nghiệp vụ</label>' +
      '<select id="modalTaskCategory" class="form-control">' +
      categories
        .map(function (c) {
          const sel = existingTask && existingTask.category === c ? ' selected' : '';
          return '<option value="' + esc(c) + '"' + sel + '>' + esc(c) + '</option>';
        })
        .join('') +
      '</select>' +
      '</div>' +
      '<div class="form-group">' +
      '<label class="form-label">Số hiệu văn bản liên quan (nếu có)</label>' +
      '<input type="text" id="modalTaskCode" class="form-control" value="' +
      esc(existingTask ? existingTask.code || '' : '') +
      '" placeholder="VD: 468/KL-TTr hoặc để trống">' +
      '</div>' +
      '</div>' +
      '<div class="form-grid-2">' +
      '<div class="form-group">' +
      '<label class="form-label">Cán bộ chủ trì thực hiện</label>' +
      staffSelectHtml +
      '</div>' +
      '<div class="form-group">' +
      '<label class="form-label">Cán bộ phối hợp</label>' +
      '<input type="text" id="modalTaskCoordinators" class="form-control" value="' +
      esc(existingTask ? existingTask.coordinators || '' : '') +
      '" placeholder="VD: Đ/c Thủy, Đ/c Duy">' +
      '</div>' +
      '</div>' +
      '<div class="form-grid-2">' +
      '<div class="form-group">' +
      '<label class="form-label">Ngày giao việc</label>' +
      '<input type="date" id="modalTaskStart" class="form-control" value="' +
      esc(existingTask ? existingTask.startDate : getTodayISO()) +
      '">' +
      '</div>' +
      '<div class="form-group">' +
      '<label class="form-label">Hạn hoàn thành *</label>' +
      '<input type="date" id="modalTaskDeadline" class="form-control" value="' +
      esc(existingTask ? existingTask.deadline : getTodayISO()) +
      '">' +
      '</div>' +
      '</div>' +
      '<div class="form-grid-2">' +
      '<div class="form-group">' +
      '<label class="form-label">Mức độ ưu tiên</label>' +
      '<select id="modalTaskPriority" class="form-control">' +
      ['Thường', 'Khẩn', 'Thượng khẩn', 'Hỏa tốc']
        .map(function (p) {
          const sel = existingTask && existingTask.priority === p ? ' selected' : '';
          return '<option value="' + p + '"' + sel + '>' + p + '</option>';
        })
        .join('') +
      '</select>' +
      '</div>' +
      '<div class="form-group">' +
      '<label class="form-label">Trạng thái & Tiến độ (%)</label>' +
      '<div style="display:flex;gap:8px">' +
      '<select id="modalTaskStatus" class="form-control" style="flex:1">' +
      ['Chưa xử lý', 'Đang xử lý', 'Đã xử lý']
        .map(function (st) {
          const sel = existingTask && existingTask.status === st ? ' selected' : '';
          return '<option value="' + st + '"' + sel + '>' + st + '</option>';
        })
        .join('') +
      '</select>' +
      '<input type="number" id="modalTaskProgress" class="form-control" style="width:82px" min="0" max="100" step="5" value="' +
      (existingTask ? Number(existingTask.progress || 0) : 0) +
      '">' +
      '</div>' +
      '</div>' +
      '</div>' +
      '<div class="form-group" style="margin-bottom:0">' +
      '<label class="form-label">Kết quả thực hiện / Ghi chú chỉ đạo</label>' +
      '<input type="text" id="modalTaskNote" class="form-control" value="' +
      esc(existingTask ? existingTask.resultNote || '' : '') +
      '" placeholder="Ghi chú tiến độ, vướng mắc hoặc kết quả đạt được...">' +
      '</div>';

    const footerHtml =
      '<button type="button" class="btn btn-secondary" id="modalTaskCancel">Hủy</button>' +
      '<button type="button" class="btn btn-primary" id="modalTaskSave">' +
      (isEdit ? 'Lưu cập nhật' : 'Thêm công việc') +
      '</button>';

    openModal(
      isEdit ? 'Cập nhật tiến độ & nội dung công việc' : 'Giao nhiệm vụ / Công việc mới',
      bodyHtml,
      footerHtml,
      { icon: 'task', subtitle: 'Phân công công việc • ' + getDeptName(targetDeptId) }
    );

    const assigneeEl = document.getElementById('modalTaskAssignee');
    const startEl = document.getElementById('modalTaskStart');
    const deadlineEl = document.getElementById('modalTaskDeadline');
    const statusEl = document.getElementById('modalTaskStatus');
    const progressEl = document.getElementById('modalTaskProgress');
    const warnEl = document.getElementById('modalTaskLeaveWarning');

    statusEl.addEventListener('change', function () {
      if (statusEl.value === 'Đã xử lý') progressEl.value = 100;
      else if (statusEl.value === 'Chưa xử lý' && Number(progressEl.value) === 100) progressEl.value = 0;
      else if (statusEl.value === 'Đang xử lý' && Number(progressEl.value) === 0) progressEl.value = 50;
    });

    function checkTaskLeaveWarn() {
      const uid = assigneeEl.value;
      const conflict = checkOfficerLeaveConflict(uid, startEl.value, deadlineEl.value);
      if (conflict) {
        const u = db.users.find(function (x) { return x.id === uid; });
        const meta = getLeaveTypeMeta(conflict.leaveType);
        warnEl.className = 'alert-box alert-warning';
        warnEl.innerHTML =
          '<div><strong>⚠️ Cảnh báo quân số:</strong> Đ/c <strong>' +
          esc(u ? u.fullName : uid) +
          '</strong> có lịch <strong>' +
          esc(meta.label) +
          ' (' +
          esc(conflict.status) +
          ')</strong> từ <strong>' +
          formatDateVN(conflict.startDate) +
          '</strong> đến <strong>' +
          formatDateVN(conflict.endDate) +
          '</strong>.</div>';
      } else {
        warnEl.className = 'hidden';
        warnEl.innerHTML = '';
      }
    }

    assigneeEl.addEventListener('change', checkTaskLeaveWarn);
    startEl.addEventListener('change', checkTaskLeaveWarn);
    deadlineEl.addEventListener('change', checkTaskLeaveWarn);
    checkTaskLeaveWarn();

    document.getElementById('modalTaskCancel').addEventListener('click', closeModal);
    document.getElementById('modalTaskSave').addEventListener('click', function () {
      const title = document.getElementById('modalTaskTitle').value.trim();
      if (!title) {
        showToast('Vui lòng nhập Tên / Nội dung công việc của phòng.', 'error');
        return;
      }

      const chosenU = db.users.find(function (u) { return u.id === assigneeEl.value; });
      const assigneeShort = chosenU
        ? (chosenU.shortNames && chosenU.shortNames[0]) || chosenU.fullName
        : assigneeEl.value;

      let statusVal = statusEl.value;
      let progVal = Math.min(100, Math.max(0, parseInt(progressEl.value, 10) || 0));
      if (progVal === 100) statusVal = 'Đã xử lý';
      else if (statusVal === 'Đã xử lý') progVal = 100;

      const payload = {
        id: existingTask ? existingTask.id : 'tsk_' + Date.now(),
        deptId: targetDeptId,
        code: document.getElementById('modalTaskCode').value.trim(),
        title: title,
        category: document.getElementById('modalTaskCategory').value,
        assigneeRaw: assigneeShort,
        coordinators: document.getElementById('modalTaskCoordinators').value.trim(),
        startDate: startEl.value || getTodayISO(),
        deadline: deadlineEl.value || getTodayISO(),
        priority: document.getElementById('modalTaskPriority').value,
        progress: progVal,
        status: statusVal,
        resultNote: document.getElementById('modalTaskNote').value.trim()
      };

      if (!Array.isArray(db.tasks)) db.tasks = [];
      if (isEdit) {
        db.tasks = db.tasks.map(function (t) { return t.id === existingTask.id ? payload : t; });
      } else {
        db.tasks.unshift(payload);
      }

      closeModal();
      saveAndRender();
      showToast(isEdit ? 'Đã cập nhật công việc thành công!' : 'Đã thêm công việc mới vào phòng!');
    });
  }

  function openTaskDetailModal(task) {
    if (!task) return;
    const off = resolveOfficer(task.assigneeRaw, task.deptId);
    const overdue = isTaskOverdue(task);
    const taskRel = getTaskRelation(task, ui.currentUser);
    const canEdit = canManageDept(ui.currentUser, task.deptId) || !!taskRel;
    const pct = Math.min(100, Math.max(0, Number(task.progress || (task.status === 'Đã xử lý' ? 100 : 0))));
    const stCls =
      task.status === 'Đã xử lý' ? 'badge-done' : task.status === 'Đang xử lý' ? 'badge-doing' : 'badge-todo';

    const bodyHtml =
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px">' +
      '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
      (task.code ? '<span class="doc-symbol" style="font-size:14px">[' + esc(task.code) + ']</span>' : '') +
      '<span class="doc-type-tag">' +
      esc(task.category || 'Công việc phòng') +
      '</span>' +
      (task.priority && task.priority !== 'Thường' ? '<span class="badge-urgent">' + esc(task.priority) + '</span>' : '') +
      (taskRel === 'lead'
        ? '<span class="badge-mine">★ Tôi chủ trì</span>'
        : taskRel === 'coord'
        ? '<span class="badge-coord">Tôi phối hợp</span>'
        : '') +
      '</div>' +
      '<div>' +
      '<span class="badge-status ' +
      stCls +
      '">' +
      esc(task.status) +
      ' (' +
      pct +
      '%)</span>' +
      (overdue ? ' <span class="badge-status badge-overdue">Quá hạn</span>' : '') +
      '</div>' +
      '</div>' +
      '<div class="modal-detail-summary">' +
      esc(task.title) +
      '</div>' +
      '<div class="modal-detail-grid">' +
      '<div class="modal-detail-item"><div class="modal-detail-label">Cán bộ chủ trì</div><div class="modal-detail-val">' +
      esc(off.fullLabel) +
      '</div></div>' +
      '<div class="modal-detail-item"><div class="modal-detail-label">Cán bộ phối hợp</div><div class="modal-detail-val">' +
      esc(task.coordinators || '—') +
      '</div></div>' +
      '<div class="modal-detail-item"><div class="modal-detail-label">Ngày giao việc</div><div class="modal-detail-val">' +
      formatDateVN(task.startDate) +
      '</div></div>' +
      '<div class="modal-detail-item"><div class="modal-detail-label">Hạn hoàn thành</div><div class="modal-detail-val" style="color:' +
      (overdue ? 'var(--danger)' : 'inherit') +
      '">' +
      formatDateVN(task.deadline) +
      (overdue ? ' (Quá hạn)' : '') +
      '</div></div>' +
      (task.resultNote
        ? '<div class="modal-detail-item span-2"><div class="modal-detail-label">Kết quả / Ghi chú tiến độ</div><div class="modal-detail-val">' +
          esc(task.resultNote) +
          '</div></div>'
        : '') +
      '</div>';

    const footerHtml =
      '<button type="button" class="btn btn-chat-tag" id="detTaskChatBtn">' +
      UI_ICONS.chat +
      ' Trao đổi nội bộ</button>' +
      (canEdit && task.status !== 'Đã xử lý'
        ? '<button type="button" class="btn btn-secondary" id="detTaskAdvanceBtn">' +
          (task.status === 'Chưa xử lý' ? '→ Chuyển Đang xử lý' : '✓ Đánh dấu Hoàn thành') +
          '</button>'
        : '') +
      (canEdit
        ? '<button type="button" class="btn btn-primary" id="detTaskEditBtn">Chỉnh sửa</button>'
        : '') +
      '<button type="button" class="btn btn-secondary" id="detTaskCloseBtn">Đóng</button>';

    openModal('Chi tiết phân công công việc', bodyHtml, footerHtml, {
      icon: 'task',
      subtitle: getDeptName(task.deptId)
    });

    document.getElementById('detTaskCloseBtn').addEventListener('click', closeModal);
    document.getElementById('detTaskChatBtn').addEventListener('click', function () {
      closeModal();
      ui.chatRoomDeptId = task.deptId;
      ui.chatAttachedDoc = {
        id: task.id,
        symbol: task.code || 'CÔNG VIỆC PHÒNG',
        docType: task.category || 'Nhiệm vụ',
        summary: task.title,
        status: task.status
      };
      switchTab('chat');
    });
    const advBtn = document.getElementById('detTaskAdvanceBtn');
    if (advBtn) {
      advBtn.addEventListener('click', function () {
        if (task.status === 'Chưa xử lý') {
          task.status = 'Đang xử lý';
          if ((task.progress || 0) < 50) task.progress = 50;
        } else {
          task.status = 'Đã xử lý';
          task.progress = 100;
        }
        closeModal();
        saveAndRender();
        showToast('Đã cập nhật tiến độ công việc → ' + task.status);
      });
    }
    const editBtn = document.getElementById('detTaskEditBtn');
    if (editBtn) {
      editBtn.addEventListener('click', function () {
        openTaskModal(task);
      });
    }
  }

  /**
   * Xuất danh sách Công việc của phòng ra tệp Microsoft Excel (.xlsx chuẩn tiếng Việt)
   */
  function exportTasksToExcel(tasks) {
    const deptLabel = getDeptName(ui.scopeDeptId);
    const fileTag = (ui.scopeDeptId === 'ALL' ? 'ToanCoQuan' : ui.scopeDeptId).replace(/[^A-Za-z0-9_-]/g, '_');

    if (window.XLSX) {
      const aoa = [
        ['THANH TRA TỈNH CAO BẰNG'],
        [deptLabel.toUpperCase()],
        ['BẢNG TỔNG HỢP PHÂN CÔNG & THEO DÕI CÔNG VIỆC CỦA PHÒNG (Ngày xuất: ' + formatDateVN(getTodayISO()) + ')'],
        [],
        ['STT', 'Mã / Số VB', 'Nội dung công việc', 'Nhóm nghiệp vụ', 'Đơn vị', 'Cán bộ chủ trì', 'Chức danh', 'Cán bộ phối hợp', 'Ngày giao', 'Hạn hoàn thành', 'Mức độ', 'Tiến độ (%)', 'Trạng thái', 'Kết quả / Ghi chú']
      ];

      tasks.forEach(function (t, idx) {
        const off = resolveOfficer(t.assigneeRaw, t.deptId);
        aoa.push([
          idx + 1,
          t.code || '',
          t.title || '',
          t.category || '',
          getDeptName(t.deptId),
          off.nameWithPrefix,
          off.title,
          t.coordinators || '',
          formatDateVN(t.startDate),
          formatDateVN(t.deadline),
          t.priority || 'Thường',
          Number(t.progress || (t.status === 'Đã xử lý' ? 100 : 0)) + '%',
          t.status || 'Chưa xử lý',
          t.resultNote || ''
        ]);
      });

      const ws = window.XLSX.utils.aoa_to_sheet(aoa);
      ws['!cols'] = [
        { wch: 6 }, { wch: 15 }, { wch: 50 }, { wch: 22 }, { wch: 20 },
        { wch: 24 }, { wch: 20 }, { wch: 26 }, { wch: 13 }, { wch: 14 },
        { wch: 12 }, { wch: 12 }, { wch: 15 }, { wch: 34 }
      ];
      const wb = window.XLSX.utils.book_new();
      window.XLSX.utils.book_append_sheet(wb, ws, 'Cong_Viec_Phong');
      window.XLSX.writeFile(wb, 'Cong_Viec_' + fileTag + '_' + getTodayISO() + '.xlsx');
      showToast('Đã xuất tệp Excel (.xlsx) gồm ' + tasks.length + ' công việc của ' + deptLabel + '!');
      return;
    }

    // Fallback CSV UTF-8 BOM mở trực tiếp trên Excel khi không có mạng CDN
    const headers = ['STT', 'Mã/Số VB', 'Nội dung công việc', 'Nhóm nghiệp vụ', 'Cán bộ chủ trì', 'Chức danh', 'Cán bộ phối hợp', 'Ngày giao', 'Hạn hoàn thành', 'Mức độ', 'Tiến độ (%)', 'Trạng thái', 'Ghi chú'];
    const rows = tasks.map(function (t, idx) {
      const off = resolveOfficer(t.assigneeRaw, t.deptId);
      const cols = [
        idx + 1,
        t.code || '',
        t.title || '',
        t.category || '',
        off.nameWithPrefix,
        off.title,
        t.coordinators || '',
        t.startDate || '',
        t.deadline || '',
        t.priority || 'Thường',
        (t.progress || 0) + '%',
        t.status || '',
        t.resultNote || ''
      ];
      return cols.map(function (c) { return '"' + String(c || '').replace(/"/g, '""') + '"'; }).join(',');
    });
    const csvContent = '\uFEFF' + headers.join(',') + '\n' + rows.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Cong_Viec_' + fileTag + '_' + getTodayISO() + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Đã xuất tệp Excel CSV gồm ' + tasks.length + ' công việc!');
  }

  /**
   * Nhập bổ sung danh sách Công việc của phòng từ tệp Excel (.xlsx / .xls / .csv)
   */
  function handleImportTasksExcel(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    if (!window.XLSX) {
      showToast('Cần kết nối mạng lần đầu để nạp thư viện đọc tệp Excel (.xlsx).', 'warn');
      return;
    }

    const targetDeptId = ui.scopeDeptId === 'ALL'
      ? (ui.currentUser.deptId !== 'ALL' ? ui.currentUser.deptId : 'NV.IV')
      : ui.scopeDeptId;

    const reader = new FileReader();
    reader.onload = function (ev) {
      try {
        const data = new Uint8Array(ev.target.result);
        const wb = window.XLSX.read(data, { type: 'array' });
        const firstSheet = wb.Sheets[wb.SheetNames[0]];
        const rows = window.XLSX.utils.sheet_to_json(firstSheet, { header: 1, defval: '' });

        // Tìm dòng tiêu đề có chứa cột "Nội dung công việc" hoặc "Tên công việc"
        let headerRowIdx = -1;
        for (let i = 0; i < Math.min(rows.length, 12); i++) {
          const joined = rows[i].join(' ').toLowerCase();
          if (joined.indexOf('nội dung') !== -1 || joined.indexOf('công việc') !== -1) {
            headerRowIdx = i;
            break;
          }
        }
        if (headerRowIdx === -1) headerRowIdx = 0;

        const headers = rows[headerRowIdx].map(function (h) { return String(h || '').trim().toLowerCase(); });
        function findCol(keywords) {
          for (let c = 0; c < headers.length; c++) {
            for (let k = 0; k < keywords.length; k++) {
              if (headers[c].indexOf(keywords[k]) !== -1) return c;
            }
          }
          return -1;
        }

        const colCode = findCol(['mã', 'số vb', 'ký hiệu']);
        const colTitle = findCol(['nội dung', 'tên công việc', 'công việc', 'trích yếu']);
        const colCat = findCol(['nhóm', 'phân loại', 'lĩnh vực']);
        const colAssignee = findCol(['chủ trì', 'thực hiện', 'tham mưu', 'cán bộ']);
        const colCoord = findCol(['phối hợp']);
        const colStart = findCol(['ngày giao', 'bắt đầu']);
        const colDeadline = findCol(['hạn', 'hoàn thành']);
        const colStatus = findCol(['trạng thái']);
        const colNote = findCol(['ghi chú', 'kết quả']);

        function parseVNDate(val) {
          if (!val) return getTodayISO();
          const s = String(val).trim();
          const mVN = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
          if (mVN) return mVN[3] + '-' + mVN[2].padStart(2, '0') + '-' + mVN[1].padStart(2, '0');
          if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
          return getTodayISO();
        }

        let addedCount = 0;
        if (!Array.isArray(db.tasks)) db.tasks = [];

        for (let r = headerRowIdx + 1; r < rows.length; r++) {
          const row = rows[r];
          const titleVal = String(colTitle !== -1 ? row[colTitle] : row[1] || row[0] || '').trim();
          if (!titleVal || titleVal.toLowerCase() === 'nội dung công việc') continue;

          const rawAssignee = colAssignee !== -1 ? String(row[colAssignee] || '').replace(/^Đ\/c\s+/i, '').trim() : ui.currentUser.fullName;
          const rawStatus = colStatus !== -1 ? String(row[colStatus] || '').trim() : 'Chưa xử lý';
          const normStatus =
            rawStatus.indexOf('Đã') !== -1 || rawStatus.toLowerCase().indexOf('hoàn thành') !== -1
              ? 'Đã xử lý'
              : rawStatus.indexOf('Đang') !== -1
              ? 'Đang xử lý'
              : 'Chưa xử lý';

          db.tasks.unshift({
            id: 'tsk_imp_' + Date.now() + '_' + r,
            deptId: targetDeptId,
            code: colCode !== -1 ? String(row[colCode] || '').trim() : '',
            title: titleVal,
            category: colCat !== -1 && row[colCat] ? String(row[colCat]).trim() : 'Tổng hợp - Nội vụ phòng',
            assigneeRaw: rawAssignee || ui.currentUser.fullName,
            coordinators: colCoord !== -1 ? String(row[colCoord] || '').trim() : '',
            startDate: colStart !== -1 ? parseVNDate(row[colStart]) : getTodayISO(),
            deadline: colDeadline !== -1 ? parseVNDate(row[colDeadline]) : getTodayISO(),
            priority: 'Thường',
            progress: normStatus === 'Đã xử lý' ? 100 : normStatus === 'Đang xử lý' ? 50 : 0,
            status: normStatus,
            resultNote: colNote !== -1 ? String(row[colNote] || '').trim() : ''
          });
          addedCount++;
        }

        e.target.value = '';
        if (addedCount > 0) {
          saveAndRender();
          showToast('Đã nhập thành công ' + addedCount + ' công việc từ tệp Excel vào ' + getDeptName(targetDeptId) + '!');
        } else {
          showToast('Không tìm thấy dòng công việc hợp lệ trong tệp Excel.', 'warn');
        }
      } catch (err) {
        showToast('Không thể đọc tệp Excel: ' + err.message, 'error');
      }
    };
    reader.readAsArrayBuffer(file);
  }

  /* ========================================================================
     4. QUẢN LÝ LỊCH NGHỈ PHÉP CỦA PHÒNG (4 THẺ QUÂN SỐ + TIMELINE THÁNG + DUYỆT)
     ======================================================================== */

  function renderLeavesView(container) {
    const staffList = getScopedUsers().filter(function (u) { return u.active !== false; });
    const leaves = getScopedLeaves();
    const today = getTodayISO();

    const onLeaveToday = leaves.filter(function (lv) {
      return lv.status === 'Đã duyệt' && lv.startDate <= today && lv.endDate >= today;
    });
    const pendingLeaves = leaves.filter(function (lv) {
      return lv.status === 'Chờ duyệt';
    });

    const avgRemaining =
      staffList.length > 0
        ? (
            staffList.reduce(function (sum, u) {
              return sum + calcRemainingAnnualLeave(u);
            }, 0) / staffList.length
          ).toFixed(1)
        : '0.0';

    const year = ui.leaveYear;
    const month = ui.leaveMonth; // 1..12
    const daysInMonth = new Date(year, month, 0).getDate();
    const monthStr = String(month).padStart(2, '0');

    let html =
      '<div class="page-header">' +
      '<div>' +
      '<h2 class="page-title">Lịch nghỉ phép &amp; Quân số</h2>' +
      '<p class="page-subtitle">' +
      esc(getDeptName(ui.scopeDeptId)) +
      ' • Tự động khấu trừ quỹ phép năm khi duyệt</p>' +
      '</div>' +
      '<div class="page-actions">' +
      '<button type="button" class="btn btn-secondary" id="btnExportLeavesReport">' + UI_ICONS.report + ' Xuất báo cáo</button>' +
      '<button type="button" class="btn btn-primary" id="btnNewLeaveReq">+ Đăng ký nghỉ phép</button>' +
      '</div>' +
      '</div>';

    // 4 Thẻ thống kê quân số
    html +=
      '<div class="kpi-grid-4">' +
      '<div class="kpi-card">' +
      '<div class="kpi-label">Tổng nhân sự phòng</div>' +
      '<div class="kpi-value">' +
      staffList.length +
      '</div>' +
      '<div class="kpi-foot">' +
      esc(getDeptName(ui.scopeDeptId)) +
      '</div>' +
      '</div>' +
      '<div class="kpi-card kpi-doing">' +
      '<div class="kpi-label">Đang nghỉ phép hôm nay</div>' +
      '<div class="kpi-value">' +
      onLeaveToday.length +
      '</div>' +
      '<div class="kpi-foot">Ngày ' +
      formatDateVN(today) +
      ' (Có mặt: ' +
      Math.max(0, staffList.length - onLeaveToday.length) +
      ')</div>' +
      '</div>' +
      '<div class="kpi-card kpi-todo">' +
      '<div class="kpi-label">Đăng ký chờ duyệt</div>' +
      '<div class="kpi-value">' +
      pendingLeaves.length +
      '</div>' +
      '<div class="kpi-foot">Chờ Lãnh đạo phòng phê duyệt</div>' +
      '</div>' +
      '<div class="kpi-card kpi-done">' +
      '<div class="kpi-label">Quỹ phép năm còn lại bình quân</div>' +
      '<div class="kpi-value">' +
      avgRemaining +
      ' <span style="font-size:14px;font-weight:600">ngày</span></div>' +
      '<div class="kpi-foot">Tự động trừ khi đơn phép năm được duyệt</div>' +
      '</div>' +
      '</div>';

    // Bảng lịch nghỉ theo tháng (Timeline trực quan)
    html +=
      '<div class="panel">' +
      '<div class="panel-header">' +
      '<div style="display:flex;align-items:center;gap:8px">' +
      '<button type="button" class="btn btn-sm btn-secondary" id="btnPrevMonth">◀</button>' +
      '<h3 class="panel-title">Bảng lịch nghỉ trực quan — Tháng ' +
      monthStr +
      '/' +
      year +
      '</h3>' +
      '<button type="button" class="btn btn-sm btn-secondary" id="btnNextMonth">▶</button>' +
      '</div>' +
      '<div class="timeline-legend">' +
      '<span class="legend-item"><span class="legend-swatch swatch-annual"></span>Phép năm (P)</span>' +
      '<span class="legend-item"><span class="legend-swatch swatch-personal"></span>Việc riêng (VR)</span>' +
      '<span class="legend-item"><span class="legend-swatch swatch-sick"></span>Ốm/Thai sản (Ô)</span>' +
      '<span class="legend-item"><span class="legend-swatch swatch-trip"></span>Công tác/Học tập (CT)</span>' +
      '<span class="legend-item"><span class="legend-swatch swatch-pending"></span>Chờ duyệt (?)</span>' +
      '</div>' +
      '</div>' +
      '<div class="timeline-scroll">' +
      '<table class="timeline-table">' +
      '<thead><tr>' +
      '<th class="sticky-staff">Cán bộ / Chức danh (Phép còn)</th>';

    for (let d = 1; d <= daysInMonth; d++) {
      const dd = String(d).padStart(2, '0');
      const iso = year + '-' + monthStr + '-' + dd;
      const dow = new Date(year, month - 1, d).getDay(); // 0 CN, 6 T7
      const isWeekend = dow === 0 || dow === 6;
      const isToday = iso === today;
      const dowLabel = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][dow];
      html +=
        '<th class="day-col' +
        (isWeekend ? ' day-weekend' : '') +
        (isToday ? ' day-today' : '') +
        '">' +
        '<div>' +
        d +
        '</div><div style="font-size:9.5px;font-weight:500">' +
        dowLabel +
        '</div></th>';
    }
    html += '</tr></thead><tbody>';

    const orderedStaffList = staffList.slice().sort(function (a, b) {
      const aMe = ui.currentUser && a.id === ui.currentUser.id ? 0 : 1;
      const bMe = ui.currentUser && b.id === ui.currentUser.id ? 0 : 1;
      return aMe - bMe;
    });

    orderedStaffList.forEach(function (u) {
      const isMe = ui.currentUser && u.id === ui.currentUser.id;
      const rem = calcRemainingAnnualLeave(u);
      const userLeaves = leaves.filter(function (lv) {
        return lv.userId === u.id && lv.status !== 'Từ chối';
      });

      html +=
        '<tr>' +
        '<td class="sticky-staff" style="' +
        (isMe ? 'background:#f5f9ff;' : '') +
        '">' +
        '<div style="font-weight:700;color:var(--text-main)">Đ/c ' +
        esc(u.fullName) +
        (isMe ? ' <span class="badge-mine">★ Tôi</span>' : '') +
        '</div>' +
        '<div style="font-size:11px;color:var(--text-muted);display:flex;justify-content:space-between">' +
        '<span>' +
        esc(u.title) +
        '</span>' +
        '<strong style="color:var(--brand-primary)">Còn ' +
        rem +
        '/' +
        (u.annualQuota || 12) +
        'P</strong>' +
        '</div>' +
        '</td>';

      for (let d = 1; d <= daysInMonth; d++) {
        const dd = String(d).padStart(2, '0');
        const iso = year + '-' + monthStr + '-' + dd;
        const dow = new Date(year, month - 1, d).getDay();
        const isWeekend = dow === 0 || dow === 6;
        const isToday = iso === today;

        const hit = userLeaves.find(function (lv) {
          return lv.startDate <= iso && lv.endDate >= iso;
        });

        let cellInner = '';
        if (hit) {
          const meta = getLeaveTypeMeta(hit.leaveType);
          const cls = hit.status === 'Chờ duyệt' ? 'pending' : hit.leaveType;
          const tip =
            'Đ/c ' +
            u.fullName +
            ' • ' +
            meta.label +
            ' (' +
            hit.status +
            '): ' +
            formatDateVN(hit.startDate) +
            ' - ' +
            formatDateVN(hit.endDate) +
            ' | ' +
            hit.reason;
          cellInner =
            '<div class="leave-cell-bar ' +
            cls +
            '" title="' +
            esc(tip) +
            '">' +
            (hit.status === 'Chờ duyệt' ? '?' : meta.short) +
            '</div>';
        }

        html +=
          '<td class="' +
          (isWeekend ? 'day-weekend ' : '') +
          (isToday ? 'day-today' : '') +
          '">' +
          cellInner +
          '</td>';
      }

      html += '</tr>';
    });

    html += '</tbody></table></div></div>';

    // Danh sách đơn xin nghỉ phép & Phê duyệt (Desktop Table + Mobile Card View)
    const sortedLeaves = leaves.slice().sort(function (a, b) {
      const aMe = ui.currentUser && a.userId === ui.currentUser.id ? 0 : 1;
      const bMe = ui.currentUser && b.userId === ui.currentUser.id ? 0 : 1;
      if (aMe !== bMe) return aMe - bMe;
      const aPend = a.status === 'Chờ duyệt' ? 0 : 1;
      const bPend = b.status === 'Chờ duyệt' ? 0 : 1;
      if (aPend !== bPend) return aPend - bPend;
      return String(b.startDate || '').localeCompare(String(a.startDate || ''));
    });

    html +=
      '<div class="panel">' +
      '<div class="panel-header">' +
      '<h3 class="panel-title">Danh sách Đơn đăng ký nghỉ phép & Công tác (' +
      sortedLeaves.length +
      ')</h3>' +
      '</div>' +
      renderLeaveRequestsHtml(sortedLeaves) +
      '</div>';

    container.innerHTML = html;

    document.getElementById('btnPrevMonth').addEventListener('click', function () {
      ui.leaveMonth--;
      if (ui.leaveMonth < 1) {
        ui.leaveMonth = 12;
        ui.leaveYear--;
      }
      renderLeavesView(container);
    });

    document.getElementById('btnNextMonth').addEventListener('click', function () {
      ui.leaveMonth++;
      if (ui.leaveMonth > 12) {
        ui.leaveMonth = 1;
        ui.leaveYear++;
      }
      renderLeavesView(container);
    });

    document.getElementById('btnNewLeaveReq').addEventListener('click', openNewLeaveModal);
    document.getElementById('btnExportLeavesReport').addEventListener('click', function () {
      openReportExportModal('leaves');
    });

    // Gắn sự kiện Duyệt / Từ chối / Xóa đơn nghỉ phép
    container.querySelectorAll('[data-leave-approve]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        handleLeaveDecision(btn.getAttribute('data-leave-approve'), 'Đã duyệt');
      });
    });

    container.querySelectorAll('[data-leave-reject]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        handleLeaveDecision(btn.getAttribute('data-leave-reject'), 'Từ chối');
      });
    });

    container.querySelectorAll('[data-leave-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.getAttribute('data-leave-del');
        openConfirmModal({
          title: 'Xóa đơn nghỉ phép',
          message: 'Bạn có chắc chắn muốn xóa đơn đăng ký nghỉ phép này không?',
          confirmLabel: 'Xóa đơn',
          danger: true,
          onConfirm: function () {
            db.leaves = db.leaves.filter(function (x) { return x.id !== id; });
            saveAndRender();
            showToast('Đã xóa đơn đăng ký nghỉ phép.');
          }
        });
      });
    });
  }

  function renderLeaveRequestsHtml(list) {
    if (!list.length) {
      return '<div style="padding:28px;text-align:center;color:var(--text-muted)">Chưa có đơn đăng ký nghỉ phép nào.</div>';
    }

    let rows = '';
    let cards = '';

    list.forEach(function (lv) {
      const u = db.users.find(function (x) { return x.id === lv.userId; });
      const nameStr = u ? 'Đ/c ' + u.fullName : lv.userId;
      const titleStr = u ? u.title : '';
      const meta = getLeaveTypeMeta(lv.leaveType);
      const canApprove = canManageDept(ui.currentUser, lv.deptId);
      const isOwner = ui.currentUser && ui.currentUser.id === lv.userId;

      let stBadge = '<span class="badge-status badge-todo">Chờ duyệt</span>';
      if (lv.status === 'Đã duyệt') stBadge = '<span class="badge-status badge-done">Đã duyệt</span>';
      else if (lv.status === 'Từ chối') stBadge = '<span class="badge-status badge-overdue">Từ chối</span>';

      const actionBtns =
        (canApprove && lv.status === 'Chờ duyệt'
          ? '<button type="button" class="btn btn-sm btn-success" data-leave-approve="' +
            esc(lv.id) +
            '">✓ Duyệt</button> ' +
            '<button type="button" class="btn btn-sm btn-danger" data-leave-reject="' +
            esc(lv.id) +
            '">✕ Từ chối</button> '
          : '') +
        ((isOwner && lv.status === 'Chờ duyệt') || canApprove
          ? '<button type="button" class="btn btn-sm btn-secondary" data-leave-del="' +
            esc(lv.id) +
            '">Xóa</button>'
          : '');

      rows +=
        '<tr' +
        (isOwner ? ' class="row-is-mine"' : '') +
        '>' +
        '<td><div class="officer-display">' +
        esc(nameStr) +
        (isOwner ? ' <span class="badge-mine">★ Của tôi</span>' : '') +
        '</div><span class="officer-title-sub">' +
        esc(titleStr) +
        '</span></td>' +
        '<td><strong>' +
        esc(meta.label) +
        '</strong>' +
        (meta.deductQuota ? '<div style="font-size:11px;color:var(--brand-primary)">Trừ quỹ phép năm</div>' : '') +
        '</td>' +
        '<td style="white-space:nowrap">' +
        formatDateVN(lv.startDate) +
        ' → ' +
        formatDateVN(lv.endDate) +
        '<div><strong>' +
        lv.days +
        ' ngày</strong></div></td>' +
        '<td>' +
        esc(lv.reason) +
        '</td>' +
        '<td>' +
        stBadge +
        (lv.approvedBy ? '<div style="font-size:11px;color:var(--text-muted);margin-top:3px">Bởi: ' + esc(lv.approvedBy) + '</div>' : '') +
        '</td>' +
        '<td><div class="row-actions">' +
        actionBtns +
        '</div></td>' +
        '</tr>';

      cards +=
        '<div class="doc-mobile-card ' +
        (lv.status === 'Chờ duyệt' ? 'is-todo' : '') +
        '">' +
        '<div class="doc-card-top">' +
        '<div><strong>' +
        esc(nameStr) +
        '</strong> <span style="font-size:11.5px;color:var(--text-muted)">(' +
        esc(titleStr) +
        ')</span></div>' +
        stBadge +
        '</div>' +
        '<div style="font-weight:700;color:var(--brand-primary-dark);margin-bottom:4px">' +
        esc(meta.label) +
        ' • ' +
        lv.days +
        ' ngày</div>' +
        '<div class="doc-card-meta">' +
        '<div><strong>Từ:</strong> ' +
        formatDateVN(lv.startDate) +
        '</div>' +
        '<div><strong>Đến:</strong> ' +
        formatDateVN(lv.endDate) +
        '</div>' +
        '<div style="grid-column:span 2"><strong>Lý do:</strong> ' +
        esc(lv.reason) +
        '</div>' +
        '</div>' +
        '<div class="doc-card-actions"><div class="row-actions">' +
        actionBtns +
        '</div></div>' +
        '</div>';
    });

    return (
      '<div class="table-responsive desktop-table-only">' +
      '<table class="data-table">' +
      '<thead><tr><th>Cán bộ</th><th>Loại nghỉ</th><th>Thời gian & Số ngày</th><th>Lý do</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>' +
      '<tbody>' +
      rows +
      '</tbody></table></div>' +
      '<div class="mobile-cards-list">' +
      cards +
      '</div>'
    );
  }

  function handleLeaveDecision(leaveId, decision) {
    const lv = db.leaves.find(function (x) { return x.id === leaveId; });
    if (!lv) return;
    if (!canManageDept(ui.currentUser, lv.deptId)) {
      showToast('Chỉ Trưởng phòng / Phó Trưởng phòng được ủy quyền mới được duyệt phép.', 'error');
      return;
    }
    lv.status = decision;
    lv.approvedBy = isAdmin(ui.currentUser) ? 'Admin' : 'Đ/c ' + ui.currentUser.fullName;
    saveAndRender();
    showToast(
      (decision === 'Đã duyệt' ? 'Đã phê duyệt ' : 'Đã từ chối ') +
        'đơn nghỉ phép' +
        (decision === 'Đã duyệt' && lv.leaveType === 'annual' ? ' (Đã tự động trừ quỹ phép năm)' : '')
    );
  }

  function openNewLeaveModal() {
    const targetDeptId = ui.currentUser.role === 'admin'
      ? (ui.scopeDeptId === 'ALL' ? 'NV.IV' : ui.scopeDeptId)
      : ui.currentUser.deptId;

    const canPickOther = canManageDept(ui.currentUser, targetDeptId);
    const deptStaff = db.users.filter(function (u) {
      return u.deptId === targetDeptId && u.active !== false && u.role !== 'admin';
    });

    if (canPickOther && deptStaff.length === 0) {
      openConfirmModal({
        title: 'Chưa có tài khoản cán bộ trong phòng',
        message: 'Đơn vị <strong>' + esc(getDeptName(targetDeptId)) + '</strong> hiện chưa được cấp tài khoản cán bộ. Bạn có muốn chuyển sang mục <strong>Quản lý Nhân sự & Tài khoản</strong> để tạo tài khoản trước không?',
        confirmLabel: 'Mở Quản lý Nhân sự',
        danger: false,
        onConfirm: function () {
          switchTab('staff');
        }
      });
      return;
    }

    const userFieldHtml = canPickOther
      ? '<select id="lvUserId" class="form-control">' +
        deptStaff
          .map(function (u) {
            return (
              '<option value="' +
              esc(u.id) +
              '"' +
              (u.id === ui.currentUser.id ? ' selected' : '') +
              '>Đ/c ' +
              esc(u.fullName) +
              ' – ' +
              esc(u.title) +
              ' (Còn ' +
              calcRemainingAnnualLeave(u) +
              ' ngày phép)</option>'
            );
          })
          .join('') +
        '</select>'
      : '<input type="text" class="form-control" disabled value="Đ/c ' +
        esc(ui.currentUser.fullName) +
        ' (Còn ' +
        calcRemainingAnnualLeave(ui.currentUser) +
        ' ngày phép năm)">' +
        '<input type="hidden" id="lvUserId" value="' +
        esc(ui.currentUser.id) +
        '">';

    const today = getTodayISO();
    const bodyHtml =
      '<div class="form-group">' +
      '<label class="form-label">Cán bộ đăng ký</label>' +
      userFieldHtml +
      '</div>' +
      '<div class="form-group">' +
      '<label class="form-label">Loại nghỉ phép / công tác *</label>' +
      '<select id="lvType" class="form-control">' +
      SEED.LOAI_NGHI_PHEP.map(function (t) {
        return (
          '<option value="' +
          t.code +
          '">' +
          esc(t.label) +
          (t.deductQuota ? ' (Trừ quỹ phép năm)' : ' (Không trừ phép năm)') +
          '</option>'
        );
      }).join('') +
      '</select>' +
      '</div>' +
      '<div class="form-grid-2">' +
      '<div class="form-group">' +
      '<label class="form-label">Từ ngày *</label>' +
      '<input type="date" id="lvStart" class="form-control" value="' +
      today +
      '">' +
      '</div>' +
      '<div class="form-group">' +
      '<label class="form-label">Đến ngày *</label>' +
      '<input type="date" id="lvEnd" class="form-control" value="' +
      today +
      '">' +
      '</div>' +
      '</div>' +
      '<div class="form-group">' +
      '<label class="form-label">Số ngày nghỉ (hỗ trợ 0.5 ngày)</label>' +
      '<input type="number" id="lvDays" class="form-control" min="0.5" step="0.5" value="1">' +
      '</div>' +
      '<div class="form-group" style="margin-bottom:0">' +
      '<label class="form-label">Lý do & Bàn giao công việc trong thời gian vắng mặt *</label>' +
      '<textarea id="lvReason" class="form-control" rows="3" placeholder="Nêu rõ lý do xin nghỉ và người nhận bàn giao theo dõi văn bản đang xử lý..."></textarea>' +
      '</div>';

    const footerHtml =
      '<button type="button" class="btn btn-secondary" id="lvCancel">Hủy</button>' +
      '<button type="button" class="btn btn-primary" id="lvSubmit">Gửi đơn đăng ký</button>';

    openModal('Đăng ký nghỉ phép / Đi công tác', bodyHtml, footerHtml, {
      icon: 'leave',
      subtitle: 'Quản lý quân số • ' + getDeptName(targetDeptId)
    });

    const startEl = document.getElementById('lvStart');
    const endEl = document.getElementById('lvEnd');
    const daysEl = document.getElementById('lvDays');

    function autoCalcWorkingDays() {
      if (!startEl.value || !endEl.value) return;
      const s = new Date(startEl.value);
      const e = new Date(endEl.value);
      if (e < s) {
        endEl.value = startEl.value;
        daysEl.value = 1;
        return;
      }
      let count = 0;
      const cur = new Date(s);
      while (cur <= e) {
        const dow = cur.getDay();
        if (dow !== 0 && dow !== 6) count++;
        cur.setDate(cur.getDate() + 1);
      }
      daysEl.value = Math.max(0.5, count || 1);
    }

    startEl.addEventListener('change', autoCalcWorkingDays);
    endEl.addEventListener('change', autoCalcWorkingDays);

    document.getElementById('lvCancel').addEventListener('click', closeModal);
    document.getElementById('lvSubmit').addEventListener('click', function () {
      const reason = document.getElementById('lvReason').value.trim();
      if (!reason) {
        showToast('Vui lòng nhập lý do đăng ký nghỉ phép.', 'error');
        return;
      }
      const uid = document.getElementById('lvUserId').value;
      const chosenU = db.users.find(function (x) { return x.id === uid; });

      const newLeave = {
        id: 'lv_' + Date.now(),
        deptId: chosenU && chosenU.deptId !== 'ALL' ? chosenU.deptId : targetDeptId,
        userId: uid,
        leaveType: document.getElementById('lvType').value,
        startDate: startEl.value,
        endDate: endEl.value,
        days: parseFloat(daysEl.value) || 1,
        reason: reason,
        status: 'Chờ duyệt',
        approvedBy: '',
        createdAt: nowDateTimeVN()
      };

      // Chuyển lịch sang đúng tháng của đơn vừa tạo để thấy ngay trên Timeline
      const parts = newLeave.startDate.split('-');
      if (parts.length === 3) {
        ui.leaveYear = parseInt(parts[0], 10);
        ui.leaveMonth = parseInt(parts[1], 10);
      }

      db.leaves.unshift(newLeave);
      closeModal();
      saveAndRender();
      showToast('Đã gửi đơn đăng ký nghỉ phép chờ Trưởng phòng phê duyệt!');
    });
  }

  /* ========================================================================
     5. KÊNH CHAT NỘI BỘ KHÉP KÍN THEO TỪNG PHÒNG (KÈM GẮN THẺ VĂN BẢN)
     ======================================================================== */

  function renderChatView(container) {
    // Khép kín: Cán bộ / Trưởng phòng chỉ vào được phòng của mình; Admin có thể chọn phòng để trao đổi
    const activeRoom = isAdmin(ui.currentUser)
      ? (ui.scopeDeptId !== 'ALL' ? ui.scopeDeptId : ui.chatRoomDeptId)
      : ui.currentUser.deptId;
    ui.chatRoomDeptId = activeRoom;
    markChatRoomAsRead(activeRoom);

    const roomMembers = db.users.filter(function (u) {
      return u.deptId === activeRoom && u.active !== false;
    });

    const roomMessages = db.messages
      .filter(function (m) {
        if (m.deptId !== activeRoom) return false;
        if (ui.chatSearch.trim()) {
          const q = ui.chatSearch.trim().toLowerCase();
          const hay = (
            (m.text || '') +
            ' ' +
            (m.senderName || '') +
            ' ' +
            (m.docRef ? m.docRef.symbol + ' ' + m.docRef.summary : '')
          ).toLowerCase();
          if (hay.indexOf(q) === -1) return false;
        }
        return true;
      })
      .sort(function (a, b) {
        return (a.ts || 0) - (b.ts || 0);
      });

    let roomSelectorHtml = '';
    if (isAdmin(ui.currentUser)) {
      roomSelectorHtml =
        '<select id="chatRoomAdminSelect" class="form-control filter-select">' +
        db.departments
          .map(function (d) {
            return (
              '<option value="' +
              esc(d.id) +
              '"' +
              (d.id === activeRoom ? ' selected' : '') +
              '>Phòng chat: ' +
              esc(d.name) +
              '</option>'
            );
          })
          .join('') +
        '</select>';
    }

    let msgsHtml = '';
    if (roomMessages.length === 0) {
      msgsHtml =
        '<div style="margin:auto;text-align:center;color:var(--text-muted);padding:30px">' +
        'Chưa có tin nhắn trao đổi nào trong kênh khép kín của <strong>' +
        esc(getDeptName(activeRoom)) +
        '</strong>.' +
        '</div>';
    } else {
      roomMessages.forEach(function (m) {
        const isMine = m.senderId === ui.currentUser.id;
        let docCardHtml = '';
        if (m.docRef) {
          // Lấy trạng thái mới nhất của văn bản nếu còn trong sổ
          const liveDoc = db.documents.find(function (d) { return d.id === m.docRef.id; });
          const curStatus = liveDoc ? liveDoc.status : m.docRef.status;
          docCardHtml =
            '<div class="chat-doc-quote" data-open-doc="' +
            esc(m.docRef.id) +
            '" title="Bấm để mở văn bản này">' +
            '<div class="chat-doc-quote-top">' +
            '<span class="chat-doc-quote-sym">📄 ' +
            esc(m.docRef.symbol) +
            ' (' +
            esc(m.docRef.docType || 'Công văn') +
            ')</span>' +
            '<span class="badge-status ' +
            (curStatus === 'Đã xử lý' ? 'badge-done' : curStatus === 'Đang xử lý' ? 'badge-doing' : 'badge-todo') +
            '">' +
            esc(curStatus) +
            '</span>' +
            '</div>' +
            '<div class="chat-doc-quote-sum">' +
            esc(m.docRef.summary) +
            '</div>' +
            '</div>';
        }

        msgsHtml +=
          '<div class="chat-msg-row' +
          (isMine ? ' mine' : '') +
          '">' +
          '<div class="chat-avatar">' +
          esc(getInitials(m.senderName)) +
          '</div>' +
          '<div class="chat-bubble">' +
          '<div class="chat-sender-header">' +
          '<span class="chat-sender-name">' +
          esc(m.senderName) +
          '</span>' +
          (m.senderTitle
            ? '<span class="chat-sender-title">' + esc(m.senderTitle) + '</span>'
            : '') +
          '<span class="chat-time">' +
          esc(m.createdAt) +
          '</span>' +
          '</div>' +
          docCardHtml +
          '<div class="chat-text">' +
          esc(m.text) +
          '</div>' +
          '</div>' +
          '</div>';
      });
    }

    let attachedBannerHtml = '';
    if (ui.chatAttachedDoc) {
      attachedBannerHtml =
        '<div class="chat-attached-preview">' +
        '<div><strong>📎 Đang đính kèm văn bản:</strong> <code>' +
        esc(ui.chatAttachedDoc.symbol) +
        '</code> — ' +
        esc(ui.chatAttachedDoc.summary.slice(0, 95)) +
        (ui.chatAttachedDoc.summary.length > 95 ? '...' : '') +
        '</div>' +
        '<button type="button" class="btn btn-sm btn-secondary" id="btnRemoveChatDoc">Bỏ gắn</button>' +
        '</div>';
    }

    const html =
      '<div class="chat-layout">' +
      '<div class="chat-topbar">' +
      '<div>' +
      '<div class="chat-room-title">' + UI_ICONS.lock + ' Kênh trao đổi nội bộ: ' +
      esc(getDeptName(activeRoom)) +
      '</div>' +
      '<div style="font-size:11.5px;color:var(--text-muted)">Phòng chat nội bộ khép kín (' +
      roomMembers.length +
      ' cán bộ trong phòng)</div>' +
      '</div>' +
      '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
      roomSelectorHtml +
      '<input type="text" id="chatSearchInput" class="form-control" style="width:185px;padding:6px 10px;font-size:12.5px" placeholder="Tìm tin nhắn / số VB..." value="' +
      esc(ui.chatSearch) +
      '">' +
      '<button type="button" class="btn btn-sm btn-secondary" id="btnPickDocForChat">+ Gắn thẻ văn bản</button>' +
      '</div>' +
      '</div>' +
      '<div class="chat-messages" id="chatMessagesScroll">' +
      msgsHtml +
      '</div>' +
      '<div class="chat-composer-wrap">' +
      attachedBannerHtml +
      '<div class="chat-input-row">' +
      '<textarea id="chatMessageInput" placeholder="Nhập nội dung trao đổi, đôn đốc tiến độ (Enter để gửi, Shift+Enter xuống dòng)..."></textarea>' +
      '<button type="button" class="btn btn-primary" id="btnSendChatMsg" style="height:42px;padding:0 18px">Gửi tin</button>' +
      '</div>' +
      '</div>' +
      '</div>';

    container.innerHTML = html;

    // Cuộn xuống tin nhắn mới nhất
    const msgBox = document.getElementById('chatMessagesScroll');
    if (msgBox) msgBox.scrollTop = msgBox.scrollHeight;

    const adminRoomSel = document.getElementById('chatRoomAdminSelect');
    if (adminRoomSel) {
      adminRoomSel.addEventListener('change', function (e) {
        ui.chatRoomDeptId = e.target.value;
        if (ui.scopeDeptId !== 'ALL') ui.scopeDeptId = e.target.value;
        renderAppChrome();
        renderChatView(container);
      });
    }

    document.getElementById('chatSearchInput').addEventListener('input', function (e) {
      ui.chatSearch = e.target.value;
      const pos = e.target.selectionStart;
      renderChatView(container);
      const el = document.getElementById('chatSearchInput');
      if (el) {
        el.focus();
        try { el.setSelectionRange(pos, pos); } catch (_) {}
      }
    });

    const removeBtn = document.getElementById('btnRemoveChatDoc');
    if (removeBtn) {
      removeBtn.addEventListener('click', function () {
        ui.chatAttachedDoc = null;
        renderChatView(container);
      });
    }

    document.getElementById('btnPickDocForChat').addEventListener('click', function () {
      openPickDocForChatModal(activeRoom);
    });

    // Bấm vào thẻ trích dẫn văn bản/công việc trong tin nhắn -> mở Popup chi tiết đồng bộ hệ thống
    container.querySelectorAll('[data-open-doc]').forEach(function (card) {
      card.addEventListener('click', function () {
        const refId = card.getAttribute('data-open-doc');
        const doc = db.documents.find(function (d) { return d.id === refId; });
        if (doc) {
          openDocDetailModal(doc);
          return;
        }
        const task = (db.tasks || []).find(function (t) { return t.id === refId; });
        if (task) {
          openTaskDetailModal(task);
          return;
        }
        showToast('Mục đính kèm này không còn trong danh sách.', 'warn');
      });
    });

    function sendCurrentMessage() {
      const input = document.getElementById('chatMessageInput');
      const text = input.value.trim();
      if (!text && !ui.chatAttachedDoc) return;

      const msg = {
        id: 'msg_' + Date.now(),
        deptId: activeRoom,
        senderId: ui.currentUser.id,
        senderName: isAdmin(ui.currentUser) ? 'Admin' : 'Đ/c ' + ui.currentUser.fullName,
        senderTitle: isAdmin(ui.currentUser) ? '' : ui.currentUser.title,
        text: text || 'Đề nghị phối hợp rà soát tiến độ văn bản đính kèm.',
        docRef: ui.chatAttachedDoc ? Object.assign({}, ui.chatAttachedDoc) : null,
        createdAt: nowDateTimeVN(),
        ts: Date.now() + 100000000000 // đảm bảo xếp sau các tin mẫu năm 2026 nếu đồng hồ máy khác
      };

      // Đảm bảo thứ tự thời gian luôn tăng dần
      const maxTs = db.messages.reduce(function (mx, m) { return Math.max(mx, m.ts || 0); }, 0);
      msg.ts = Math.max(Date.now(), maxTs + 1000);

      db.messages.push(msg);
      ui.chatAttachedDoc = null;
      markChatRoomAsRead(activeRoom);
      saveAndRender();
    }

    document.getElementById('btnSendChatMsg').addEventListener('click', sendCurrentMessage);
    document.getElementById('chatMessageInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendCurrentMessage();
      }
    });
  }

  function openPickDocForChatModal(roomDeptId) {
    const roomDocs = db.documents.filter(function (d) { return d.deptId === roomDeptId; });
    const bodyHtml =
      '<div class="form-group">' +
      '<label class="form-label">Chọn văn bản của ' +
      esc(getDeptName(roomDeptId)) +
      ' để gắn thẻ trích dẫn vào khung Chat</label>' +
      '<select id="pickChatDocSelect" class="form-control">' +
      roomDocs
        .map(function (d) {
          return (
            '<option value="' +
            esc(d.id) +
            '">[' +
            esc(d.symbol) +
            ' - ' +
            esc(d.status) +
            '] ' +
            esc(d.summary.slice(0, 75)) +
            '</option>'
          );
        })
        .join('') +
      '</select>' +
      '</div>';

    const footerHtml =
      '<button type="button" class="btn btn-secondary" id="pickDocCancel">Hủy</button>' +
      '<button type="button" class="btn btn-primary" id="pickDocConfirm">Đính kèm vào Chat</button>';

    openModal('Đính kèm thẻ văn bản vào phòng Chat', bodyHtml, footerHtml, {
      size: 'sm',
      icon: 'doc',
      subtitle: 'Trao đổi nội bộ • ' + getDeptName(roomDeptId)
    });
    document.getElementById('pickDocCancel').addEventListener('click', closeModal);
    document.getElementById('pickDocConfirm').addEventListener('click', function () {
      const selEl = document.getElementById('pickChatDocSelect');
      const doc = db.documents.find(function (d) { return d.id === selEl.value; });
      if (doc) {
        ui.chatAttachedDoc = {
          id: doc.id,
          symbol: doc.symbol,
          docType: doc.docType || SEED.classifyDocBySymbol(doc.symbol),
          summary: doc.summary,
          status: doc.status
        };
      }
      closeModal();
      renderActiveView();
    });
  }

  /* ========================================================================
     6. QUẢN LÝ NHÂN SỰ ĐẾN CẤP TRƯỞNG PHÒNG & QUẢN TRỊ TÀI KHOẢN CÁC PHÒNG BAN
     ======================================================================== */

  function renderStaffAndDeptsView(container) {
    const adminMode = isAdmin(ui.currentUser);
    const canEditStaff = adminMode || canManageDept(
      ui.currentUser,
      ui.scopeDeptId === 'ALL' ? null : ui.scopeDeptId
    );

    // Nếu là Admin: cho phép lọc xem & quản lý tài khoản của TẤT CẢ các phòng ban khác nhau ngay tại bảng
    const effectiveStaffDept = adminMode
      ? (ui.scopeDeptId !== 'ALL' ? ui.scopeDeptId : ui.staffDeptFilter)
      : ui.currentUser.deptId;

    const allNonAdminUsers = db.users.filter(function (u) { return u.role !== 'admin'; });
    const staffList = allNonAdminUsers.filter(function (u) {
      if (effectiveStaffDept !== 'ALL' && u.deptId !== effectiveStaffDept) return false;
      if (ui.staffSearch.trim()) {
        const q = ui.staffSearch.trim().toLowerCase();
        const hay = (
          (u.fullName || '') +
          ' ' +
          (u.username || '') +
          ' ' +
          (u.title || '') +
          ' ' +
          getDeptName(u.deptId) +
          ' ' +
          (u.shortNames || []).join(' ')
        ).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    // Thống kê các "Tên ngắn" đang xuất hiện trong dữ liệu văn bản
    const unlinkedNames = [];
    getScopedDocs().forEach(function (d) {
      const res = resolveOfficer(d.drafterRaw, d.deptId);
      if (!res.matched && d.drafterRaw && unlinkedNames.indexOf(d.drafterRaw) === -1) {
        unlinkedNames.push(d.drafterRaw);
      }
    });

    let html =
      '<div class="page-header">' +
      '<div>' +
      '<h2 class="page-title">Nhân sự &amp; Phòng ban</h2>' +
      '<p class="page-subtitle">' +
      (adminMode
        ? 'Quản trị tài khoản, phân quyền Trưởng phòng và danh mục đơn vị'
        : 'Danh sách cán bộ trong phòng và liên kết tên ngắn sổ văn bản') +
      '</p>' +
      '</div>' +
      '<div class="page-actions">' +
      '<button type="button" class="btn btn-secondary" id="btnChangeMyPwd">' + UI_ICONS.key + ' Đổi mật khẩu của tôi</button>' +
      (adminMode
        ? '<button type="button" class="btn btn-gold" id="btnAddDept">+ Thêm Phòng/Ban</button>'
        : '') +
      (canEditStaff
        ? '<button type="button" class="btn btn-primary" id="btnAddStaff">+ Thêm tài khoản mới</button>'
        : '') +
      '</div>' +
      '</div>';

    if (unlinkedNames.length > 0) {
      html +=
        '<div class="alert-box alert-warning">' +
        '<div>Phát hiện tên ngắn chưa liên kết tài khoản trong sổ văn bản: <strong>' +
        esc(unlinkedNames.join(', ')) +
        '</strong>. Bấm "Sửa" vào cán bộ tương ứng để gắn tên ngắn tự động đồng bộ!</div>' +
        '</div>';
    }

    // Khu vực Quản lý danh sách Phòng/Ban (hiển thị cho Admin)
    if (adminMode) {
      html +=
        '<div class="panel">' +
        '<div class="panel-header">' +
        '<h3 class="panel-title">Danh sách các Phòng / Ban trực thuộc (' +
        db.departments.length +
        ' đơn vị — Quản lý đến cấp Trưởng phòng)</h3>' +
        '</div>' +
        '<div class="table-responsive">' +
        '<table class="data-table">' +
        '<thead><tr><th>Mã đơn vị</th><th>Tên Phòng / Ban</th><th>Trưởng phòng</th><th>Nhân sự</th><th>Văn bản / Công việc</th><th>Thao tác quản trị</th></tr></thead>' +
        '<tbody>' +
        db.departments
          .map(function (dept) {
            const head = db.users.find(function (u) {
              return u.deptId === dept.id && (u.role === 'dept_head' || u.title === 'Trưởng phòng');
            });
            const countStaff = db.users.filter(function (u) { return u.deptId === dept.id && u.role !== 'admin'; }).length;
            const countDocs = db.documents.filter(function (d) { return d.deptId === dept.id; }).length;
            const countTasks = (db.tasks || []).filter(function (t) { return t.deptId === dept.id; }).length;
            return (
              '<tr>' +
              '<td><span class="doc-symbol">' +
              esc(dept.code) +
              '</span></td>' +
              '<td><strong>' +
              esc(dept.name) +
              '</strong><div style="font-size:11.5px;color:var(--text-muted)">' +
              esc(dept.description || '') +
              '</div></td>' +
              '<td>' +
              (head ? '<strong>Đ/c ' + esc(head.fullName) + '</strong> (<code>' + esc(head.username) + '</code>)' : '<span style="color:#b45309">Chưa có Trưởng phòng</span>') +
              '</td>' +
              '<td>' +
              countStaff +
              ' tài khoản</td>' +
              '<td>' +
              countDocs +
              ' VB • ' +
              countTasks +
              ' CV</td>' +
              '<td><div class="row-actions">' +
              '<button type="button" class="btn btn-sm btn-primary" data-add-user-dept="' +
              esc(dept.id) +
              '">+ Thêm TK phòng này</button>' +
              '<button type="button" class="btn btn-sm btn-secondary" data-assign-head="' +
              esc(dept.id) +
              '">+ Cấp TK Trưởng phòng</button>' +
              '<button type="button" class="btn btn-sm btn-secondary" data-edit-dept="' +
              esc(dept.id) +
              '">Sửa</button>' +
              '<button type="button" class="btn btn-sm btn-danger" data-del-dept="' +
              esc(dept.id) +
              '">Xóa</button>' +
              '</div></td>' +
              '</tr>'
            );
          })
          .join('') +
        '</tbody></table></div></div>';
    }

    // Thanh lọc Phòng ban & Tìm kiếm tài khoản
    const deptFilterHtml = adminMode && ui.scopeDeptId === 'ALL'
      ? '<select id="staffDeptFilterSelect" class="form-control filter-select">' +
        '<option value="ALL"' +
        (ui.staffDeptFilter === 'ALL' ? ' selected' : '') +
        '>Tất cả các Phòng/Ban (' +
        allNonAdminUsers.length +
        ' tài khoản)</option>' +
        db.departments
          .map(function (d) {
            const cnt = allNonAdminUsers.filter(function (u) { return u.deptId === d.id; }).length;
            return (
              '<option value="' +
              esc(d.id) +
              '"' +
              (ui.staffDeptFilter === d.id ? ' selected' : '') +
              '>' +
              esc(d.name) +
              ' (' +
              cnt +
              ')</option>'
            );
          })
          .join('') +
        '</select>'
      : '';

    // Bảng danh sách cán bộ & tài khoản các phòng ban
    html +=
      '<div class="panel">' +
      '<div class="panel-header">' +
      '<h3 class="panel-title">Danh sách Tài khoản & Nhân sự (' +
      staffList.length +
      ' tài khoản)</h3>' +
      '</div>' +
      '<div class="filter-toolbar">' +
      '<div class="search-input-wrap">' +
      '<span class="search-icon">' + UI_ICONS.search + '</span>' +
      '<input type="text" id="staffSearchInput" class="form-control" placeholder="Tìm họ tên cán bộ, tên đăng nhập, chức danh, tên ngắn..." value="' +
      esc(ui.staffSearch) +
      '">' +
      '</div>' +
      deptFilterHtml +
      '</div>' +
      '<div class="table-responsive">' +
      '<table class="data-table">' +
      '<thead><tr><th>Họ tên & Chức danh (Đến cấp Trưởng phòng)</th><th>Tên đăng nhập</th><th>Phòng / Ban</th><th>Tên ngắn đồng bộ VB</th><th>Quỹ phép năm</th><th>Trạng thái</th><th>Thao tác tài khoản</th></tr></thead>' +
      '<tbody>' +
      (staffList.length === 0
        ? '<tr><td colspan="7" style="text-align:center;padding:26px;color:var(--text-muted)">Chưa có tài khoản nào trong phạm vi đang chọn.</td></tr>'
        : staffList
            .map(function (u) {
              const shorts = (u.shortNames || []).join(', ');
              const rem = calcRemainingAnnualLeave(u);
              const canManageThisUser = adminMode || canManageDept(ui.currentUser, u.deptId);
              return (
                '<tr>' +
                '<td>' +
                '<div class="officer-display">Đ/c ' +
                esc(u.fullName) +
                ' – ' +
                esc(u.title) +
                '</div>' +
                (u.title === 'Phó trưởng phòng' && u.isAuthorizedDeputy
                  ? '<span class="badge-status badge-done" style="margin-top:3px">Được ủy quyền điều hành & duyệt phép</span>'
                  : '') +
                '</td>' +
                '<td><code>' +
                esc(u.username) +
                '</code></td>' +
                '<td><strong>' +
                esc(getDeptName(u.deptId)) +
                '</strong></td>' +
                '<td>' +
                (shorts
                  ? '<span class="doc-type-tag cong-van">' + esc(shorts) + '</span>'
                  : '<span style="color:var(--text-muted)">—</span>') +
                '</td>' +
                '<td>Còn <strong>' +
                rem +
                '</strong> / ' +
                (u.annualQuota || 12) +
                ' ngày</td>' +
                '<td>' +
                (u.active !== false
                  ? '<span class="badge-status badge-done">Hoạt động</span>'
                  : '<span class="badge-status badge-overdue">Đã khóa</span>') +
                '</td>' +
                '<td><div class="row-actions">' +
                (canManageThisUser
                  ? '<button type="button" class="btn btn-sm btn-secondary" data-pwd-user="' +
                    esc(u.id) +
                    '" title="Đổi mật khẩu tài khoản này">' + UI_ICONS.key + ' Đổi MK</button>' +
                    '<button type="button" class="btn btn-sm btn-secondary" data-edit-user="' +
                    esc(u.id) +
                    '">Sửa</button>' +
                    (u.id !== ui.currentUser.id
                      ? '<button type="button" class="btn btn-sm ' +
                        (u.active !== false ? 'btn-secondary' : 'btn-success') +
                        '" data-toggle-user="' +
                        esc(u.id) +
                        '">' +
                        (u.active !== false ? 'Khóa' : 'Mở') +
                        '</button>' +
                        '<button type="button" class="btn btn-sm btn-danger" data-del-user="' +
                        esc(u.id) +
                        '">Xóa</button>'
                      : '')
                  : '<span style="font-size:12px;color:var(--text-muted)">Chỉ xem</span>') +
                '</div></td>' +
                '</tr>'
              );
            })
            .join('')) +
      '</tbody></table></div></div>';

    container.innerHTML = html;

    document.getElementById('btnChangeMyPwd').addEventListener('click', function () {
      openChangePasswordModal(ui.currentUser);
    });

    const addStaffBtn = document.getElementById('btnAddStaff');
    if (addStaffBtn) {
      addStaffBtn.addEventListener('click', function () {
        const presetDept = effectiveStaffDept !== 'ALL' ? effectiveStaffDept : (db.departments[0] ? db.departments[0].id : 'NV.IV');
        openUserModal(null, { presetDeptId: presetDept });
      });
    }

    const addDeptBtn = document.getElementById('btnAddDept');
    if (addDeptBtn) {
      addDeptBtn.addEventListener('click', function () {
        openDeptModal(null);
      });
    }

    const staffDeptSel = document.getElementById('staffDeptFilterSelect');
    if (staffDeptSel) {
      staffDeptSel.addEventListener('change', function (e) {
        ui.staffDeptFilter = e.target.value;
        renderStaffAndDeptsView(container);
      });
    }

    const staffSearchEl = document.getElementById('staffSearchInput');
    staffSearchEl.addEventListener('input', function (e) {
      ui.staffSearch = e.target.value;
      const pos = e.target.selectionStart;
      renderStaffAndDeptsView(container);
      const next = document.getElementById('staffSearchInput');
      if (next) {
        next.focus();
        try { next.setSelectionRange(pos, pos); } catch (_) {}
      }
    });

    container.querySelectorAll('[data-add-user-dept]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openUserModal(null, { presetDeptId: btn.getAttribute('data-add-user-dept') });
      });
    });

    container.querySelectorAll('[data-edit-dept]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const d = db.departments.find(function (x) { return x.id === btn.getAttribute('data-edit-dept'); });
        if (d) openDeptModal(d);
      });
    });

    container.querySelectorAll('[data-del-dept]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const deptId = btn.getAttribute('data-del-dept');
        const dept = db.departments.find(function (x) { return x.id === deptId; });
        if (!dept) return;
        if (db.departments.length <= 1) {
          showToast('Hệ thống cần giữ tối thiểu 01 phòng/ban hoạt động.', 'warn');
          return;
        }
        const memberCount = db.users.filter(function (u) { return u.deptId === deptId && u.role !== 'admin'; }).length;
        const msg = memberCount > 0
          ? 'Phòng <strong>"' + esc(dept.name) + '"</strong> hiện có <strong>' + memberCount + '</strong> tài khoản. Xác nhận xóa phòng ban này cùng các tài khoản trực thuộc?'
          : 'Xác nhận xóa đơn vị <strong>"' + esc(dept.name) + '"</strong> khỏi danh sách?';
        openConfirmModal({
          title: 'Xóa đơn vị Phòng / Ban',
          message: msg,
          confirmLabel: 'Xóa đơn vị',
          danger: true,
          onConfirm: function () {
            db.departments = db.departments.filter(function (d) { return d.id !== deptId; });
            db.users = db.users.filter(function (u) { return u.role === 'admin' || u.deptId !== deptId; });
            if (ui.scopeDeptId === deptId) ui.scopeDeptId = 'ALL';
            if (ui.staffDeptFilter === deptId) ui.staffDeptFilter = 'ALL';
            saveAndRender();
            showToast('Đã xóa đơn vị ' + dept.name);
          }
        });
      });
    });

    container.querySelectorAll('[data-assign-head]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openUserModal(null, { presetDeptId: btn.getAttribute('data-assign-head'), presetHead: true });
      });
    });

    container.querySelectorAll('[data-pwd-user]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const u = db.users.find(function (x) { return x.id === btn.getAttribute('data-pwd-user'); });
        if (u) openChangePasswordModal(u);
      });
    });

    container.querySelectorAll('[data-edit-user]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const u = db.users.find(function (x) { return x.id === btn.getAttribute('data-edit-user'); });
        if (u) openUserModal(u, null);
      });
    });

    container.querySelectorAll('[data-toggle-user]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const u = db.users.find(function (x) { return x.id === btn.getAttribute('data-toggle-user'); });
        if (!u) return;
        u.active = u.active === false ? true : false;
        saveAndRender();
        showToast((u.active ? 'Đã mở khóa ' : 'Đã khóa ') + 'tài khoản Đ/c ' + u.fullName);
      });
    });

    container.querySelectorAll('[data-del-user]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const uid = btn.getAttribute('data-del-user');
        const u = db.users.find(function (x) { return x.id === uid; });
        if (!u) return;
        if (u.id === ui.currentUser.id) {
          showToast('Không thể tự xóa tài khoản đang đăng nhập.', 'error');
          return;
        }
        if (!adminMode && !canManageDept(ui.currentUser, u.deptId)) {
          showToast('Bạn không có quyền xóa tài khoản thuộc phòng ban khác.', 'error');
          return;
        }
        openConfirmModal({
          title: 'Xóa tài khoản người dùng',
          message: 'Xác nhận xóa vĩnh viễn tài khoản <code>' + esc(u.username) + '</code> (<strong>Đ/c ' + esc(u.fullName) + '</strong> – ' + esc(getDeptName(u.deptId)) + ')?',
          confirmLabel: 'Xóa tài khoản',
          danger: true,
          onConfirm: function () {
            db.users = db.users.filter(function (x) { return x.id !== uid; });
            saveAndRender();
            showToast('Đã xóa tài khoản Đ/c ' + u.fullName + ' (' + getDeptName(u.deptId) + ')');
          }
        });
      });
    });
  }

  /**
   * Cửa sổ Đổi mật khẩu nhanh (cho Admin đổi mật khẩu mọi tài khoản các phòng ban hoặc cá nhân tự đổi mật khẩu)
   */
  function openChangePasswordModal(targetUser) {
    if (!targetUser) return;
    const isSelf = ui.currentUser && ui.currentUser.id === targetUser.id;
    const canResetWithoutOld = isAdmin(ui.currentUser) || (!isSelf && canManageDept(ui.currentUser, targetUser.deptId));

    const bodyHtml =
      '<div class="alert-box alert-info" style="margin-bottom:14px">' +
      '<div>Tài khoản: <strong>' +
      esc(targetUser.role === 'admin' ? targetUser.fullName : 'Đ/c ' + targetUser.fullName) +
      '</strong> (Tên đăng nhập: <code>' +
      esc(targetUser.username) +
      '</code>' +
      (targetUser.deptId && targetUser.deptId !== 'ALL' ? ' • ' + esc(getDeptName(targetUser.deptId)) : '') +
      ')</div>' +
      '</div>' +
      (!canResetWithoutOld
        ? '<div class="form-group">' +
          '<label class="form-label">Mật khẩu hiện tại *</label>' +
          '<input type="password" id="pwdCurrentInput" class="form-control" placeholder="Nhập mật khẩu hiện tại">' +
          '</div>'
        : '') +
      '<div class="form-group">' +
      '<label class="form-label">Mật khẩu mới *</label>' +
      '<input type="password" id="pwdNewInput" class="form-control" placeholder="Nhập mật khẩu mới">' +
      '</div>' +
      '<div class="form-group" style="margin-bottom:0">' +
      '<label class="form-label">Nhập lại mật khẩu mới *</label>' +
      '<input type="password" id="pwdConfirmInput" class="form-control" placeholder="Xác nhận lại mật khẩu mới">' +
      '</div>';

    const footerHtml =
      '<button type="button" class="btn btn-secondary" id="pwdModalCancel">Hủy</button>' +
      '<button type="button" class="btn btn-primary" id="pwdModalSave">Lưu mật khẩu mới</button>';

    openModal(isSelf ? 'Đổi mật khẩu tài khoản của tôi' : 'Đổi mật khẩu tài khoản cán bộ', bodyHtml, footerHtml, {
      size: 'sm',
      icon: 'key',
      subtitle: 'Bảo mật tài khoản hệ thống'
    });

    document.getElementById('pwdModalCancel').addEventListener('click', closeModal);
    document.getElementById('pwdModalSave').addEventListener('click', function () {
      if (!canResetWithoutOld) {
        const curPwd = document.getElementById('pwdCurrentInput').value;
        if (curPwd !== targetUser.password) {
          showToast('Mật khẩu hiện tại không chính xác!', 'error');
          return;
        }
      }
      const newPwd = document.getElementById('pwdNewInput').value.trim();
      const cfmPwd = document.getElementById('pwdConfirmInput').value.trim();
      if (!newPwd) {
        showToast('Vui lòng nhập mật khẩu mới.', 'error');
        return;
      }
      if (newPwd !== cfmPwd) {
        showToast('Mật khẩu xác nhận không khớp!', 'error');
        return;
      }

      targetUser.password = newPwd;
      closeModal();
      saveAndRender();
      showToast('Đã đổi mật khẩu cho tài khoản "' + targetUser.username + '" thành công!');
    });
  }

  function openDeptModal(existingDept) {
    if (!isAdmin(ui.currentUser)) return;
    const isEdit = !!existingDept;

    const bodyHtml =
      '<div class="form-grid-2">' +
      '<div class="form-group">' +
      '<label class="form-label">Mã ký hiệu đơn vị (theo NĐ 30) *</label>' +
      '<input type="text" id="deptCodeInput" class="form-control" ' +
      (isEdit ? 'disabled ' : '') +
      'value="' +
      esc(existingDept ? existingDept.code : '') +
      '" placeholder="VD: NV.V hoặc PGS">' +
      '</div>' +
      '<div class="form-group">' +
      '<label class="form-label">Tên Phòng / Ban *</label>' +
      '<input type="text" id="deptNameInput" class="form-control" value="' +
      esc(existingDept ? existingDept.name : '') +
      '" placeholder="VD: Phòng Nghiệp vụ V">' +
      '</div>' +
      '</div>' +
      '<div class="form-group" style="margin-bottom:0">' +
      '<label class="form-label">Chức năng, địa bàn phụ trách</label>' +
      '<textarea id="deptDescInput" class="form-control" rows="2">' +
      esc(existingDept ? existingDept.description || '' : '') +
      '</textarea>' +
      '</div>';

    const footerHtml =
      '<button type="button" class="btn btn-secondary" id="deptCancel">Hủy</button>' +
      '<button type="button" class="btn btn-primary" id="deptSave">Lưu đơn vị</button>';

    openModal(isEdit ? 'Cập nhật thông tin Phòng / Ban' : 'Thêm Phòng / Ban trực thuộc mới', bodyHtml, footerHtml, {
      icon: 'user',
      subtitle: 'Cơ cấu tổ chức • Thanh tra tỉnh Cao Bằng'
    });

    document.getElementById('deptCancel').addEventListener('click', closeModal);
    document.getElementById('deptSave').addEventListener('click', function () {
      const code = document.getElementById('deptCodeInput').value.trim().toUpperCase();
      const name = document.getElementById('deptNameInput').value.trim();
      const desc = document.getElementById('deptDescInput').value.trim();
      if (!code || !name) {
        showToast('Vui lòng nhập Mã ký hiệu và Tên phòng/ban.', 'error');
        return;
      }
      if (isEdit) {
        existingDept.name = name;
        existingDept.description = desc;
      } else {
        if (db.departments.some(function (d) { return d.id.toUpperCase() === code; })) {
          showToast('Mã đơn vị này đã tồn tại.', 'error');
          return;
        }
        db.departments.push({ id: code, code: code, name: name, description: desc });
      }
      closeModal();
      saveAndRender();
      showToast('Đã lưu thông tin ' + name);
    });
  }

  function openUserModal(existingUser, options) {
    const isEdit = !!existingUser;
    const opts = options || {};
    const defaultDept = existingUser
      ? existingUser.deptId
      : opts.presetDeptId || (ui.scopeDeptId === 'ALL' ? 'NV.IV' : ui.scopeDeptId);

    const defaultTitle = existingUser
      ? existingUser.title
      : opts.presetHead
      ? 'Trưởng phòng'
      : 'Thanh tra viên';

    const canChangeDept = isAdmin(ui.currentUser);
    const canAuthorizeDeputy = isStrictDeptHeadOrAdmin(ui.currentUser, defaultDept);

    const bodyHtml =
      '<div class="form-grid-2">' +
      '<div class="form-group">' +
      '<label class="form-label">Họ và tên cán bộ *</label>' +
      '<input type="text" id="uFullName" class="form-control" value="' +
      esc(existingUser ? existingUser.fullName : '') +
      '" placeholder="VD: Nguyễn Văn A">' +
      '</div>' +
      '<div class="form-group">' +
      '<label class="form-label">Chức danh (5 mức chuẩn) *</label>' +
      '<select id="uTitle" class="form-control">' +
      SEED.CHUC_DANH_PHONG.map(function (cd) {
        // Chỉ Admin hoặc chính Trưởng phòng mới gán mức Trưởng phòng
        if (cd === 'Trưởng phòng' && !isAdmin(ui.currentUser) && (!existingUser || existingUser.title !== 'Trưởng phòng')) {
          return '';
        }
        return (
          '<option value="' +
          esc(cd) +
          '"' +
          (defaultTitle === cd ? ' selected' : '') +
          '>' +
          esc(cd) +
          '</option>'
        );
      }).join('') +
      '</select>' +
      '</div>' +
      '</div>' +
      '<div class="form-grid-2">' +
      '<div class="form-group">' +
      '<label class="form-label">Tên đăng nhập *</label>' +
      '<input type="text" id="uUsername" class="form-control" value="' +
      esc(existingUser ? existingUser.username : '') +
      '" placeholder="VD: anhnv">' +
      '</div>' +
      '<div class="form-group">' +
      '<label class="form-label">Mật khẩu *</label>' +
      '<input type="password" id="uPassword" class="form-control" value="' +
      esc(existingUser ? existingUser.password : '') +
      '" placeholder="Nhập mật khẩu tài khoản">' +
      '</div>' +
      '</div>' +
      '<div class="form-grid-2">' +
      '<div class="form-group">' +
      '<label class="form-label">Đơn vị công tác</label>' +
      (canChangeDept
        ? '<select id="uDept" class="form-control">' +
          db.departments
            .map(function (d) {
              return (
                '<option value="' +
                esc(d.id) +
                '"' +
                (defaultDept === d.id ? ' selected' : '') +
                '>' +
                esc(d.name) +
                '</option>'
              );
            })
            .join('') +
          '</select>'
        : '<input type="text" class="form-control" disabled value="' +
          esc(getDeptName(defaultDept)) +
          '"><input type="hidden" id="uDept" value="' +
          esc(defaultDept) +
          '">') +
      '</div>' +
      '<div class="form-group">' +
      '<label class="form-label">Tổng quỹ phép năm (ngày)</label>' +
      '<input type="number" id="uQuota" class="form-control" min="0" max="30" value="' +
      (existingUser ? existingUser.annualQuota || 12 : 12) +
      '">' +
      '</div>' +
      '</div>' +
      '<div class="form-group">' +
      '<label class="form-label">Liên kết "Tên ngắn" trong sổ văn bản cũ (phân cách bằng dấu phẩy)</label>' +
      '<input type="text" id="uShortNames" class="form-control" value="' +
      esc(existingUser && existingUser.shortNames ? existingUser.shortNames.join(', ') : '') +
      '" placeholder="VD: Tuấn Anh, T.Anh">' +
      '<div style="font-size:11.5px;color:var(--text-muted);margin-top:4px">Hệ thống tự động đối chiếu các tên ngắn này để hiển thị chuẩn: <strong>Đ/c Họ tên – Chức danh</strong> trên toàn bộ Sổ văn bản & Biểu đồ.</div>' +
      '</div>' +
      (canAuthorizeDeputy
        ? '<div class="form-group" style="margin-bottom:0">' +
          '<label class="checkbox-label">' +
          '<input type="checkbox" id="uDeputyAuth"' +
          (existingUser && existingUser.isAuthorizedDeputy ? ' checked' : '') +
          '>' +
          '<span>Ủy quyền quản lý phòng & phê duyệt đơn nghỉ phép (áp dụng cho Phó trưởng phòng)</span>' +
          '</label>' +
          '</div>'
        : '');

    const footerHtml =
      '<button type="button" class="btn btn-secondary" id="uCancel">Hủy</button>' +
      '<button type="button" class="btn btn-primary" id="uSave">Lưu tài khoản</button>';

    openModal(
      isEdit ? 'Cập nhật cán bộ & Liên kết tên ngắn' : opts.presetHead ? 'Cấp tài khoản Trưởng phòng' : 'Cấp tài khoản cán bộ mới',
      bodyHtml,
      footerHtml,
      { icon: 'user', subtitle: 'Quản lý nhân sự & tài khoản • ' + getDeptName(defaultDept) }
    );

    document.getElementById('uCancel').addEventListener('click', closeModal);
    document.getElementById('uSave').addEventListener('click', function () {
      const fullName = document.getElementById('uFullName').value.trim();
      const title = document.getElementById('uTitle').value;
      const username = document.getElementById('uUsername').value.trim();
      const password = document.getElementById('uPassword').value.trim();
      const deptId = document.getElementById('uDept').value;
      const quota = parseInt(document.getElementById('uQuota').value, 10) || 12;
      const shortsRaw = document.getElementById('uShortNames').value;
      const shortNames = shortsRaw
        .split(',')
        .map(function (s) { return s.trim(); })
        .filter(Boolean);

      if (!fullName || !username || !password) {
        showToast('Vui lòng nhập đầy đủ Họ tên, Tên đăng nhập và Mật khẩu.', 'error');
        return;
      }

      const duplicate = db.users.find(function (u) {
        return u.username.toLowerCase() === username.toLowerCase() && (!existingUser || u.id !== existingUser.id);
      });
      if (duplicate) {
        showToast('Tên đăng nhập "' + username + '" đã tồn tại.', 'error');
        return;
      }

      const deputyEl = document.getElementById('uDeputyAuth');
      const isAuthorizedDeputy =
        title === 'Trưởng phòng'
          ? true
          : deputyEl
          ? deputyEl.checked
          : existingUser
          ? !!existingUser.isAuthorizedDeputy
          : false;

      const role = title === 'Trưởng phòng' ? 'dept_head' : 'staff';

      const autoShorts = (function () {
        if (shortNames.length) return shortNames;
        const parts = fullName.split(/\s+/).filter(Boolean);
        if (parts.length >= 2) {
          const twoWords = parts.slice(-2).join(' ');
          const oneWord = parts[parts.length - 1];
          return twoWords.toLowerCase() !== oneWord.toLowerCase() ? [twoWords, oneWord] : [oneWord];
        }
        return parts.length ? [parts[0]] : [];
      })();

      if (isEdit) {
        existingUser.fullName = fullName;
        existingUser.title = title;
        existingUser.role = existingUser.role === 'admin' ? 'admin' : role;
        existingUser.username = username;
        existingUser.password = password;
        existingUser.deptId = deptId;
        existingUser.annualQuota = quota;
        existingUser.shortNames = autoShorts;
        existingUser.isAuthorizedDeputy = isAuthorizedDeputy;
      } else {
        db.users.push({
          id: 'u_' + Date.now(),
          username: username,
          password: password,
          fullName: fullName,
          title: title,
          role: role,
          deptId: deptId,
          shortNames: autoShorts,
          annualQuota: quota,
          usedLeaveBase: 0,
          active: true,
          isAuthorizedDeputy: isAuthorizedDeputy
        });
      }

      closeModal();
      saveAndRender();
      showToast('Đã lưu thông tin Đ/c ' + fullName + ' – ' + title);
    });
  }

  /* ========================================================================
     7. LƯU TRỮ FIREBASE ĐỊNH SẴN & SAO LƯU DỮ LIỆU HỆ THỐNG
     ======================================================================== */

  function exportFullBackupExcel() {
    if (!window.XLSX) {
      exportTasksToExcel(getScopedTasks());
      return;
    }
    const wb = window.XLSX.utils.book_new();
    const deptLabel = getDeptName(ui.scopeDeptId);
    const fileTag = (ui.scopeDeptId === 'ALL' ? 'ToanCoQuan' : ui.scopeDeptId).replace(/[^A-Za-z0-9_-]/g, '_');

    // Sheet 1: Công việc của phòng
    const taskRows = [
      ['THANH TRA TỈNH CAO BẰNG — ' + deptLabel.toUpperCase()],
      ['DANH SÁCH CÔNG VIỆC CỦA PHÒNG'],
      [],
      ['STT', 'Mã / Số VB', 'Nội dung công việc', 'Nhóm nghiệp vụ', 'Đơn vị', 'Cán bộ chủ trì', 'Chức danh', 'Phối hợp', 'Ngày giao', 'Hạn hoàn thành', 'Tiến độ (%)', 'Trạng thái', 'Ghi chú']
    ];
    getScopedTasks().forEach(function (t, i) {
      const off = resolveOfficer(t.assigneeRaw, t.deptId);
      taskRows.push([
        i + 1, t.code || '', t.title || '', t.category || '', getDeptName(t.deptId),
        off.nameWithPrefix, off.title, t.coordinators || '', formatDateVN(t.startDate),
        formatDateVN(t.deadline), (t.progress || 0) + '%', t.status || '', t.resultNote || ''
      ]);
    });
    const wsTasks = window.XLSX.utils.aoa_to_sheet(taskRows);
    wsTasks['!cols'] = [{ wch: 6 }, { wch: 15 }, { wch: 48 }, { wch: 22 }, { wch: 20 }, { wch: 24 }, { wch: 18 }, { wch: 24 }, { wch: 13 }, { wch: 13 }, { wch: 12 }, { wch: 15 }, { wch: 30 }];
    window.XLSX.utils.book_append_sheet(wb, wsTasks, 'Cong_Viec');

    // Sheet 2: Sổ văn bản
    const docRows = [
      ['THANH TRA TỈNH CAO BẰNG — ' + deptLabel.toUpperCase()],
      ['SỔ VĂN BẢN THAM MƯU & VĂN BẢN ĐI'],
      [],
      ['STT', 'Số / Ký hiệu', 'Loại văn bản', 'Sổ', 'Đơn vị', 'Ngày ban hành', 'Hạn xử lý', 'Trích yếu', 'Nơi nhận', 'Người tham mưu', 'Chức danh', 'Trạng thái']
    ];
    getScopedDocs().forEach(function (d, i) {
      const off = resolveOfficer(d.drafterRaw, d.deptId);
      docRows.push([
        i + 1, d.symbol || '', d.docType || SEED.classifyDocBySymbol(d.symbol),
        d.book === 'tham_muu' ? 'Tham mưu' : 'Văn bản đi', getDeptName(d.deptId),
        formatDateVN(d.issueDate), formatDateVN(d.deadline), d.summary || '',
        d.recipient || '', off.nameWithPrefix, off.title, d.status || ''
      ]);
    });
    const wsDocs = window.XLSX.utils.aoa_to_sheet(docRows);
    wsDocs['!cols'] = [{ wch: 6 }, { wch: 16 }, { wch: 15 }, { wch: 14 }, { wch: 20 }, { wch: 13 }, { wch: 13 }, { wch: 48 }, { wch: 24 }, { wch: 24 }, { wch: 18 }, { wch: 15 }];
    window.XLSX.utils.book_append_sheet(wb, wsDocs, 'So_Van_Ban');

    // Sheet 3: Lịch nghỉ phép
    const leaveRows = [
      ['THANH TRA TỈNH CAO BẰNG — ' + deptLabel.toUpperCase()],
      ['DANH SÁCH NGHỈ PHÉP & CÔNG TÁC'],
      [],
      ['STT', 'Cán bộ', 'Chức danh', 'Đơn vị', 'Loại nghỉ', 'Từ ngày', 'Đến ngày', 'Số ngày', 'Lý do', 'Trạng thái', 'Người duyệt']
    ];
    getScopedLeaves().forEach(function (lv, i) {
      const u = db.users.find(function (x) { return x.id === lv.userId; });
      const meta = getLeaveTypeMeta(lv.leaveType);
      leaveRows.push([
        i + 1, u ? 'Đ/c ' + u.fullName : lv.userId, u ? u.title : '', getDeptName(lv.deptId),
        meta.label, formatDateVN(lv.startDate), formatDateVN(lv.endDate), lv.days,
        lv.reason || '', lv.status || '', lv.approvedBy || ''
      ]);
    });
    const wsLeaves = window.XLSX.utils.aoa_to_sheet(leaveRows);
    window.XLSX.utils.book_append_sheet(wb, wsLeaves, 'Nghi_Phep');

    window.XLSX.writeFile(wb, 'Sao_Luu_Tong_Hop_' + fileTag + '_' + getTodayISO() + '.xlsx');
    showToast('Đã xuất tệp Excel sao lưu tổng hợp (Công việc, Văn bản, Nghỉ phép)!');
  }

  /* ========================================================================
     TRUNG TÂM XUẤT BÁO CÁO THEO THÁNG, QUÝ, NĂM & TỰ CHỌN NGÀY
     ======================================================================== */

  function openReportExportModal(defaultScope) {
    const state = {
      mode: ui.periodMode === 'all' ? 'month' : ui.periodMode,
      month: ui.periodMonth || 12,
      quarter: ui.periodQuarter || 'Q4',
      year: ui.periodYear || 2026,
      from: ui.periodFrom || '2026-11-15',
      to: ui.periodTo || getTodayISO(),
      scope: defaultScope || 'both_books' // 'both_books' | 'tham_muu' | 'van_ban_di' | 'tasks' | 'leaves' | 'full'
    };

    function getRange() {
      return resolvePeriodRange(state.mode, state.year, state.month, state.quarter, state.from, state.to);
    }

    function collectDataForRange(range) {
      const allDocs = getScopedDocs().filter(function (d) {
        return isDateInRange(d.issueDate, range);
      });
      const docsThamMuu = allDocs.filter(function (d) { return d.book === 'tham_muu'; });
      const docsVbDi = allDocs.filter(function (d) { return d.book === 'van_ban_di'; });
      const tasks = getScopedTasks().filter(function (t) {
        return isSpanOverlappingRange(t.startDate, t.deadline, range);
      });
      const leaves = getScopedLeaves().filter(function (lv) {
        return isSpanOverlappingRange(lv.startDate, lv.endDate, range);
      });
      return {
        allDocs: allDocs,
        docsThamMuu: docsThamMuu,
        docsVbDi: docsVbDi,
        tasks: tasks,
        leaves: leaves
      };
    }

    function renderModalContent() {
      const range = getRange();
      const data = collectDataForRange(range);

      let targetDocs = data.allDocs;
      if (state.scope === 'tham_muu') targetDocs = data.docsThamMuu;
      else if (state.scope === 'van_ban_di') targetDocs = data.docsVbDi;

      const byType = {};
      const byOfficer = {};
      targetDocs.forEach(function (d) {
        const t = d.docType || SEED.classifyDocBySymbol(d.symbol, d.summary);
        byType[t] = (byType[t] || 0) + 1;
        const raw = String(d.drafterRaw || '').trim();
        const offLabel = raw ? resolveOfficer(raw, d.deptId).nameWithPrefix : 'Chưa ghi tên';
        byOfficer[offLabel] = (byOfficer[offLabel] || 0) + 1;
      });

      const typePills = Object.keys(byType)
        .sort(function (a, b) { return byType[b] - byType[a]; })
        .map(function (k) {
          return '<span class="report-stat-pill">' + esc(k) + ': <strong>' + byType[k] + '</strong></span>';
        })
        .join('');

      const officerPills = Object.keys(byOfficer)
        .sort(function (a, b) { return byOfficer[b] - byOfficer[a]; })
        .map(function (k) {
          return '<span class="report-stat-pill">' + esc(k) + ': <strong>' + byOfficer[k] + '</strong></span>';
        })
        .join('');

      let controlsHtml = '';
      const yearOpts = [2025, 2026, 2027]
        .map(function (yr) {
          return '<option value="' + yr + '"' + (Number(state.year) === yr ? ' selected' : '') + '>Năm ' + yr + '</option>';
        })
        .join('');

      if (state.mode === 'month') {
        controlsHtml =
          '<div class="form-grid-2">' +
          '<div class="form-group">' +
          '<label class="form-label">Chọn Tháng báo cáo</label>' +
          '<select id="repMonthSel" class="form-control">' +
          [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
            .map(function (m) {
              return (
                '<option value="' +
                m +
                '"' +
                (Number(state.month) === m ? ' selected' : '') +
                '>Tháng ' +
                String(m).padStart(2, '0') +
                '</option>'
              );
            })
            .join('') +
          '</select>' +
          '</div>' +
          '<div class="form-group">' +
          '<label class="form-label">Chọn Năm</label>' +
          '<select id="repYearSel" class="form-control">' +
          yearOpts +
          '</select>' +
          '</div>' +
          '</div>';
      } else if (state.mode === 'quarter') {
        controlsHtml =
          '<div class="form-grid-2">' +
          '<div class="form-group">' +
          '<label class="form-label">Chọn Quý / Kỳ sơ kết</label>' +
          '<select id="repQuarterSel" class="form-control">' +
          Object.keys(QUARTER_META)
            .map(function (qk) {
              return (
                '<option value="' +
                qk +
                '"' +
                (state.quarter === qk ? ' selected' : '') +
                '>' +
                esc(QUARTER_META[qk].label) +
                '</option>'
              );
            })
            .join('') +
          '</select>' +
          '</div>' +
          '<div class="form-group">' +
          '<label class="form-label">Chọn Năm</label>' +
          '<select id="repYearSel" class="form-control">' +
          yearOpts +
          '</select>' +
          '</div>' +
          '</div>';
      } else if (state.mode === 'year') {
        controlsHtml =
          '<div class="form-group">' +
          '<label class="form-label">Chọn Năm tổng kết báo cáo</label>' +
          '<select id="repYearSel" class="form-control">' +
          yearOpts +
          '</select>' +
          '</div>';
      } else if (state.mode === 'custom') {
        controlsHtml =
          '<div class="form-grid-2">' +
          '<div class="form-group">' +
          '<label class="form-label">Từ ngày *</label>' +
          '<input type="date" id="repFromInput" class="form-control" value="' +
          esc(state.from) +
          '">' +
          '</div>' +
          '<div class="form-group">' +
          '<label class="form-label">Đến ngày *</label>' +
          '<input type="date" id="repToInput" class="form-control" value="' +
          esc(state.to) +
          '">' +
          '</div>' +
          '</div>' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px">' +
          '<button type="button" class="btn btn-sm btn-secondary" data-preset-range="giaoban">Kỳ giao ban (15 tháng trước → 14 tháng này)</button>' +
          '<button type="button" class="btn btn-sm btn-secondary" data-preset-range="mtd">Từ đầu tháng đến nay</button>' +
          '<button type="button" class="btn btn-sm btn-secondary" data-preset-range="30d">30 ngày gần nhất</button>' +
          '</div>';
      }

      const bodyHtml =
        '<div class="period-mode-tabs">' +
        '<button type="button" class="period-mode-btn' + (state.mode === 'month' ? ' active' : '') + '" data-rep-mode="month">Theo Tháng</button>' +
        '<button type="button" class="period-mode-btn' + (state.mode === 'quarter' ? ' active' : '') + '" data-rep-mode="quarter">Theo Quý</button>' +
        '<button type="button" class="period-mode-btn' + (state.mode === 'year' ? ' active' : '') + '" data-rep-mode="year">Theo Năm</button>' +
        '<button type="button" class="period-mode-btn' + (state.mode === 'custom' ? ' active' : '') + '" data-rep-mode="custom">Tự chọn ngày</button>' +
        '</div>' +
        controlsHtml +
        '<div class="form-group" style="margin-bottom:0">' +
        '<label class="form-label">Nội dung sổ / biểu báo cáo cần xuất</label>' +
        '<select id="repScopeSel" class="form-control">' +
        '<option value="both_books"' + (state.scope === 'both_books' ? ' selected' : '') + '>Sổ văn bản (Gồm cả Sổ văn bản tham mưu & Sổ văn bản đi)</option>' +
        '<option value="tham_muu"' + (state.scope === 'tham_muu' ? ' selected' : '') + '>Chỉ Sổ văn bản tham mưu</option>' +
        '<option value="van_ban_di"' + (state.scope === 'van_ban_di' ? ' selected' : '') + '>Chỉ Sổ theo dõi văn bản đi của phòng</option>' +
        '<option value="tasks"' + (state.scope === 'tasks' ? ' selected' : '') + '>Báo cáo Phân công công việc của phòng</option>' +
        '<option value="leaves"' + (state.scope === 'leaves' ? ' selected' : '') + '>Báo cáo Lịch nghỉ phép & Công tác</option>' +
        '<option value="full"' + (state.scope === 'full' ? ' selected' : '') + '>Báo cáo Tổng hợp toàn diện (Thống kê + 2 Sổ VB + Công việc + Nghỉ phép)</option>' +
        '</select>' +
        '</div>' +
        '<div class="report-preview-card">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">' +
        '<strong style="color:var(--brand-primary-darker);font-size:13.5px">Số liệu trong kỳ: ' +
        esc(range.label) +
        '</strong>' +
        '<span style="font-size:12px;color:var(--text-muted)">(' +
        formatDateVN(range.start) +
        ' → ' +
        formatDateVN(range.end) +
        ')</span>' +
        '</div>' +
        '<div class="report-stat-pills">' +
        '<span class="report-stat-pill">Tổng văn bản: <strong>' + data.allDocs.length + '</strong></span>' +
        '<span class="report-stat-pill">Sổ tham mưu: <strong>' + data.docsThamMuu.length + '</strong></span>' +
        '<span class="report-stat-pill">Sổ VB đi: <strong>' + data.docsVbDi.length + '</strong></span>' +
        '<span class="report-stat-pill">Công việc: <strong>' + data.tasks.length + '</strong></span>' +
        '<span class="report-stat-pill">Đơn phép/CT: <strong>' + data.leaves.length + '</strong></span>' +
        '</div>' +
        (typePills
          ? '<div style="margin-top:8px;font-size:11.5px;color:var(--text-muted);font-weight:600">Phân theo loại văn bản:</div><div class="report-stat-pills" style="margin-top:4px">' +
            typePills +
            '</div>'
          : '') +
        (officerPills
          ? '<div style="margin-top:8px;font-size:11.5px;color:var(--text-muted);font-weight:600">Phân theo người tham mưu:</div><div class="report-stat-pills" style="margin-top:4px">' +
            officerPills +
            '</div>'
          : '') +
        '</div>';

      const footerHtml =
        '<button type="button" class="btn btn-secondary" id="repApplyViewBtn" title="Lọc trực tiếp trên màn hình theo kỳ này">Xem trên màn hình</button>' +
        '<button type="button" class="btn btn-secondary" id="repPrintBtn">In biểu A4 / PDF</button>' +
        '<button type="button" class="btn btn-primary" id="repExportExcelBtn">' + UI_ICONS.report + ' Xuất Excel (.XLSX)</button>';

      openModal('Xuất báo cáo Tháng • Quý • Năm • Tự chọn ngày', bodyHtml, footerHtml, {
        size: 'lg',
        icon: 'report',
        subtitle: 'Kết xuất báo cáo • ' + getDeptName(ui.scopeDeptId)
      });

      const modalBody = document.getElementById('appModalBody');
      modalBody.querySelectorAll('[data-rep-mode]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          state.mode = btn.getAttribute('data-rep-mode');
          renderModalContent();
        });
      });

      const mSel = document.getElementById('repMonthSel');
      if (mSel) {
        mSel.addEventListener('change', function (e) {
          state.month = parseInt(e.target.value, 10) || 1;
          renderModalContent();
        });
      }
      const qSel = document.getElementById('repQuarterSel');
      if (qSel) {
        qSel.addEventListener('change', function (e) {
          state.quarter = e.target.value;
          renderModalContent();
        });
      }
      const ySel = document.getElementById('repYearSel');
      if (ySel) {
        ySel.addEventListener('change', function (e) {
          state.year = parseInt(e.target.value, 10) || 2026;
          renderModalContent();
        });
      }
      const fInp = document.getElementById('repFromInput');
      if (fInp) {
        fInp.addEventListener('change', function (e) {
          state.from = e.target.value;
          renderModalContent();
        });
      }
      const tInp = document.getElementById('repToInput');
      if (tInp) {
        tInp.addEventListener('change', function (e) {
          state.to = e.target.value;
          renderModalContent();
        });
      }

      modalBody.querySelectorAll('[data-preset-range]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const p = btn.getAttribute('data-preset-range');
          const now = new Date();
          const curY = now.getFullYear();
          const curM = now.getMonth() + 1;
          if (p === 'giaoban') {
            const prevDate = new Date(curY, curM - 2, 15);
            const endDate = new Date(curY, curM - 1, 14);
            state.from =
              prevDate.getFullYear() +
              '-' +
              String(prevDate.getMonth() + 1).padStart(2, '0') +
              '-15';
            state.to =
              endDate.getFullYear() +
              '-' +
              String(endDate.getMonth() + 1).padStart(2, '0') +
              '-14';
          } else if (p === 'mtd') {
            state.from = curY + '-' + String(curM).padStart(2, '0') + '-01';
            state.to = getTodayISO();
          } else if (p === '30d') {
            const d30 = new Date(now.getTime() - 29 * 86400000);
            state.from =
              d30.getFullYear() +
              '-' +
              String(d30.getMonth() + 1).padStart(2, '0') +
              '-' +
              String(d30.getDate()).padStart(2, '0');
            state.to = getTodayISO();
          }
          renderModalContent();
        });
      });

      document.getElementById('repScopeSel').addEventListener('change', function (e) {
        state.scope = e.target.value;
        renderModalContent();
      });

      document.getElementById('repApplyViewBtn').addEventListener('click', function () {
        ui.periodMode = state.mode;
        ui.periodMonth = state.month;
        ui.periodQuarter = state.quarter;
        ui.periodYear = state.year;
        ui.periodFrom = state.from;
        ui.periodTo = state.to;
        if (state.scope === 'tham_muu' || state.scope === 'van_ban_di') {
          ui.docBookFilter = state.scope;
          closeModal();
          switchTab('documents');
        } else if (state.scope === 'tasks') {
          closeModal();
          switchTab('tasks');
        } else {
          closeModal();
          renderActiveView();
        }
        showToast('Đã áp dụng bộ lọc kỳ: ' + getRange().label);
      });

      document.getElementById('repPrintBtn').addEventListener('click', function () {
        const curRange = getRange();
        exportPeriodReportPrint(curRange, state.scope, collectDataForRange(curRange));
      });

      document.getElementById('repExportExcelBtn').addEventListener('click', function () {
        const curRange = getRange();
        exportPeriodReportExcel(curRange, state.scope, collectDataForRange(curRange));
        closeModal();
      });
    }

    renderModalContent();
  }

  function buildDocSheetRows(deptUpper, bookTitle, periodLabel, docs) {
    const sorted = docs.slice().sort(function (a, b) {
      const cmp = String(a.issueDate || '').localeCompare(String(b.issueDate || ''));
      if (cmp !== 0) return cmp;
      return Number(a.stt || 0) - Number(b.stt || 0);
    });

    const aoa = [
      ['THANH TRA TỈNH CAO BẰNG'],
      [deptUpper],
      [bookTitle.toUpperCase() + ' — ' + periodLabel.toUpperCase()],
      [],
      ['TT', 'Số Công văn; ngày, tháng, năm ban hành', 'Loại văn bản', 'Nội dung văn bản', 'Người tham mưu', 'Ghi chú / Lưu trữ', 'Trạng thái']
    ];

    sorted.forEach(function (d, idx) {
      const raw = String(d.drafterRaw || '').trim();
      const offLabel = raw ? resolveOfficer(raw, d.deptId).fullLabel : '';
      const symAndDate =
        d.symbol && d.symbol.toLowerCase().indexOf('ngày ') === 0
          ? d.symbol
          : (d.symbol || '') + (d.issueDate ? ' ngày ' + formatDateVN(d.issueDate) : '');

      aoa.push([
        idx + 1,
        symAndDate.trim(),
        d.docType || SEED.classifyDocBySymbol(d.symbol, d.summary),
        d.summary || '',
        offLabel,
        d.note || '',
        d.status || 'Đã xử lý'
      ]);
    });
    return aoa;
  }

  function exportPeriodReportExcel(range, scope, data) {
    const deptLabel = getDeptName(ui.scopeDeptId);
    const deptUpper = deptLabel.toUpperCase();
    const fileTag = (ui.scopeDeptId === 'ALL' ? 'ToanCoQuan' : ui.scopeDeptId).replace(/[^A-Za-z0-9_-]/g, '_');

    if (!window.XLSX) {
      // Fallback CSV khi mất mạng
      const list = scope === 'tham_muu' ? data.docsThamMuu : scope === 'van_ban_di' ? data.docsVbDi : data.allDocs;
      exportDocsToCsv(list);
      return;
    }

    const wb = window.XLSX.utils.book_new();

    // 1. Sheet TỔNG HỢP THỐNG KÊ KỲ BÁO CÁO
    const targetDocs =
      scope === 'tham_muu'
        ? data.docsThamMuu
        : scope === 'van_ban_di'
        ? data.docsVbDi
        : data.allDocs;

    const byType = {};
    const byOfficer = {};
    targetDocs.forEach(function (d) {
      const t = d.docType || SEED.classifyDocBySymbol(d.symbol, d.summary);
      byType[t] = (byType[t] || 0) + 1;
      const raw = String(d.drafterRaw || '').trim();
      const offName = raw ? resolveOfficer(raw, d.deptId).fullLabel : 'Chưa ghi tên người tham mưu';
      byOfficer[offName] = (byOfficer[offName] || 0) + 1;
    });

    const sumAoa = [
      ['THANH TRA TỈNH CAO BẰNG'],
      [deptUpper],
      ['BÁO CÁO TỔNG HỢP VĂN BẢN & CÔNG VIỆC — ' + range.label.toUpperCase()],
      ['Khoảng thời gian: Từ ngày ' + formatDateVN(range.start) + ' đến ngày ' + formatDateVN(range.end) + ' (Xuất ngày ' + formatDateVN(getTodayISO()) + ')'],
      [],
      ['I. CHỈ TIÊU TỔNG HỢP TRONG KỲ', 'SỐ LƯỢNG'],
      ['Tổng số văn bản ban hành / tham mưu', data.allDocs.length],
      ['  - Trong đó: Sổ văn bản tham mưu', data.docsThamMuu.length],
      ['  - Trong đó: Sổ theo dõi văn bản đi của phòng', data.docsVbDi.length],
      ['Tổng số đầu việc công việc trong kỳ', data.tasks.length],
      ['Tổng số lượt nghỉ phép / công tác trong kỳ', data.leaves.length],
      [],
      ['II. THỐNG KÊ THEO LOẠI VĂN BẢN', 'SỐ LƯỢNG']
    ];

    Object.keys(byType)
      .sort(function (a, b) { return byType[b] - byType[a]; })
      .forEach(function (t) {
        sumAoa.push([t, byType[t]]);
      });

    sumAoa.push([]);
    sumAoa.push(['III. THỐNG KÊ KHỐI LƯỢNG THEO NGƯỜI THAM MƯU', 'SỐ LƯỢNG VĂN BẢN']);
    Object.keys(byOfficer)
      .sort(function (a, b) { return byOfficer[b] - byOfficer[a]; })
      .forEach(function (off) {
        sumAoa.push([off, byOfficer[off]]);
      });

    const wsSum = window.XLSX.utils.aoa_to_sheet(sumAoa);
    wsSum['!cols'] = [{ wch: 52 }, { wch: 22 }];
    window.XLSX.utils.book_append_sheet(wb, wsSum, 'Tong_Hop_Ky');

    // 2. Các Sheet chi tiết theo lựa chọn
    const docColsWidth = [
      { wch: 6 }, { wch: 30 }, { wch: 16 }, { wch: 58 }, { wch: 26 }, { wch: 26 }, { wch: 14 }
    ];

    if (scope === 'both_books' || scope === 'tham_muu' || scope === 'full') {
      const wsTM = window.XLSX.utils.aoa_to_sheet(
        buildDocSheetRows(deptUpper, 'Sổ văn bản tham mưu', range.label, data.docsThamMuu)
      );
      wsTM['!cols'] = docColsWidth;
      window.XLSX.utils.book_append_sheet(wb, wsTM, 'So_Tham_Muu');
    }

    if (scope === 'both_books' || scope === 'van_ban_di' || scope === 'full') {
      const wsDi = window.XLSX.utils.aoa_to_sheet(
        buildDocSheetRows(deptUpper, 'Sổ theo dõi văn bản đi', range.label, data.docsVbDi)
      );
      wsDi['!cols'] = docColsWidth;
      window.XLSX.utils.book_append_sheet(wb, wsDi, 'So_Van_Ban_Di');
    }

    if (scope === 'tasks' || scope === 'full') {
      const taskAoa = [
        ['THANH TRA TỈNH CAO BẰNG'],
        [deptUpper],
        ['BÁO CÁO PHÂN CÔNG & TIẾN ĐỘ CÔNG VIỆC — ' + range.label.toUpperCase()],
        [],
        ['STT', 'Mã / Số VB', 'Nội dung công việc', 'Nhóm nghiệp vụ', 'Cán bộ chủ trì', 'Phối hợp', 'Ngày giao', 'Hạn hoàn thành', 'Tiến độ (%)', 'Trạng thái', 'Kết quả / Ghi chú']
      ];
      data.tasks.forEach(function (t, i) {
        const raw = String(t.assigneeRaw || '').trim();
        const off = raw ? resolveOfficer(raw, t.deptId).fullLabel : '';
        taskAoa.push([
          i + 1, t.code || '', t.title || '', t.category || '', off, t.coordinators || '',
          formatDateVN(t.startDate), formatDateVN(t.deadline), (t.progress || 0) + '%', t.status || '', t.resultNote || ''
        ]);
      });
      const wsTasks = window.XLSX.utils.aoa_to_sheet(taskAoa);
      wsTasks['!cols'] = [{ wch: 6 }, { wch: 15 }, { wch: 50 }, { wch: 22 }, { wch: 26 }, { wch: 24 }, { wch: 13 }, { wch: 13 }, { wch: 12 }, { wch: 15 }, { wch: 32 }];
      window.XLSX.utils.book_append_sheet(wb, wsTasks, 'Cong_Viec_Phong');
    }

    if (scope === 'leaves' || scope === 'full') {
      const lvAoa = [
        ['THANH TRA TỈNH CAO BẰNG'],
        [deptUpper],
        ['BÁO CÁO LỊCH NGHỈ PHÉP & CÔNG TÁC — ' + range.label.toUpperCase()],
        [],
        ['STT', 'Cán bộ', 'Chức danh', 'Loại nghỉ / Công tác', 'Từ ngày', 'Đến ngày', 'Số ngày', 'Lý do', 'Trạng thái', 'Người duyệt']
      ];
      data.leaves.forEach(function (lv, i) {
        const u = db.users.find(function (x) { return x.id === lv.userId; });
        const meta = getLeaveTypeMeta(lv.leaveType);
        lvAoa.push([
          i + 1, u ? 'Đ/c ' + u.fullName : lv.userId, u ? u.title : '', meta.label,
          formatDateVN(lv.startDate), formatDateVN(lv.endDate), lv.days, lv.reason || '', lv.status || '', lv.approvedBy || ''
        ]);
      });
      const wsLv = window.XLSX.utils.aoa_to_sheet(lvAoa);
      wsLv['!cols'] = [{ wch: 6 }, { wch: 24 }, { wch: 18 }, { wch: 22 }, { wch: 13 }, { wch: 13 }, { wch: 10 }, { wch: 36 }, { wch: 14 }, { wch: 22 }];
      window.XLSX.utils.book_append_sheet(wb, wsLv, 'Nghi_Phep');
    }

    const fileName = 'Bao_Cao_' + fileTag + '_' + range.slug + '.xlsx';
    window.XLSX.writeFile(wb, fileName);
    showToast('Đã xuất báo cáo Excel: ' + range.label + '!');
  }

  function exportPeriodReportPrint(range, scope, data) {
    const deptLabel = getDeptName(ui.scopeDeptId);
    const docsToPrint = (
      scope === 'tham_muu'
        ? data.docsThamMuu
        : scope === 'van_ban_di'
        ? data.docsVbDi
        : data.allDocs
    )
      .slice()
      .sort(function (a, b) {
        return String(a.issueDate || '').localeCompare(String(b.issueDate || ''));
      });

    const titleMap = {
      both_books: 'BÁO CÁO THỐNG KÊ SỔ VĂN BẢN THAM MƯU & VĂN BẢN ĐI',
      tham_muu: 'BÁO CÁO SỔ VĂN BẢN THAM MƯU',
      van_ban_di: 'BÁO CÁO SỔ THEO DÕI VĂN BẢN ĐI CỦA PHÒNG',
      tasks: 'BÁO CÁO KẾT QUẢ THỰC HIỆN CÔNG VIỆC CỦA PHÒNG',
      leaves: 'BÁO CÁO TỔNG HỢP NGHỈ PHÉP & CÔNG TÁC',
      full: 'BÁO CÁO TỔNG HỢP CÔNG TÁC VĂN BẢN & ĐIỀU HÀNH NỘI BỘ'
    };

    let tableHtml = '';
    if (scope === 'tasks') {
      tableHtml =
        '<table><thead><tr><th>STT</th><th>Số VB</th><th>Nội dung công việc</th><th>Cán bộ chủ trì</th><th>Thời hạn</th><th>Tiến độ</th><th>Trạng thái</th></tr></thead><tbody>' +
        data.tasks
          .map(function (t, i) {
            const raw = String(t.assigneeRaw || '').trim();
            const off = raw ? resolveOfficer(raw, t.deptId).fullLabel : '';
            return (
              '<tr><td style="text-align:center">' +
              (i + 1) +
              '</td><td>' +
              esc(t.code || '') +
              '</td><td>' +
              esc(t.title) +
              '</td><td>' +
              esc(off) +
              '</td><td style="text-align:center">' +
              formatDateVN(t.deadline) +
              '</td><td style="text-align:center">' +
              (t.progress || 0) +
              '%</td><td>' +
              esc(t.status) +
              '</td></tr>'
            );
          })
          .join('') +
        '</tbody></table>';
    } else if (scope === 'leaves') {
      tableHtml =
        '<table><thead><tr><th>STT</th><th>Cán bộ</th><th>Loại nghỉ</th><th>Từ ngày</th><th>Đến ngày</th><th>Số ngày</th><th>Lý do</th><th>Trạng thái</th></tr></thead><tbody>' +
        data.leaves
          .map(function (lv, i) {
            const u = db.users.find(function (x) { return x.id === lv.userId; });
            const meta = getLeaveTypeMeta(lv.leaveType);
            return (
              '<tr><td style="text-align:center">' +
              (i + 1) +
              '</td><td>' +
              esc(u ? 'Đ/c ' + u.fullName : lv.userId) +
              '</td><td>' +
              esc(meta.label) +
              '</td><td style="text-align:center">' +
              formatDateVN(lv.startDate) +
              '</td><td style="text-align:center">' +
              formatDateVN(lv.endDate) +
              '</td><td style="text-align:center">' +
              lv.days +
              '</td><td>' +
              esc(lv.reason) +
              '</td><td>' +
              esc(lv.status) +
              '</td></tr>'
            );
          })
          .join('') +
        '</tbody></table>';
    } else {
      tableHtml =
        '<table><thead><tr><th style="width:42px">TT</th><th style="width:165px">Số, ký hiệu; ngày ban hành</th><th style="width:95px">Loại VB</th><th>Nội dung văn bản</th><th style="width:135px">Người tham mưu</th></tr></thead><tbody>' +
        docsToPrint
          .map(function (d, i) {
            const raw = String(d.drafterRaw || '').trim();
            const off = raw ? resolveOfficer(raw, d.deptId).fullLabel : '';
            const symDate =
              d.symbol && d.symbol.toLowerCase().indexOf('ngày ') === 0
                ? d.symbol
                : (d.symbol || '') + (d.issueDate ? ' ngày ' + formatDateVN(d.issueDate) : '');
            return (
              '<tr><td style="text-align:center">' +
              (i + 1) +
              '</td><td>' +
              esc(symDate) +
              '</td><td>' +
              esc(d.docType || SEED.classifyDocBySymbol(d.symbol, d.summary)) +
              '</td><td>' +
              esc(d.summary) +
              '</td><td>' +
              esc(off) +
              '</td></tr>'
            );
          })
          .join('') +
        '</tbody></table>';
    }

    const win = window.open('', '_blank');
    if (!win) {
      showToast('Trình duyệt đang chặn cửa sổ bật lên. Vui lòng cho phép mở tab in hoặc dùng nút Xuất Excel (.XLSX).', 'warn');
      return;
    }

    win.document.write(
      '<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><title>' +
        esc(titleMap[scope] || 'Báo cáo') +
        ' - ' +
        esc(range.label) +
        '</title>' +
        '<style>' +
        'body{font-family:"Times New Roman",Times,serif;color:#000;margin:20mm 15mm;font-size:13pt;line-height:1.4}' +
        '.gov-head{display:flex;justify-content:space-between;margin-bottom:18px;text-align:center}' +
        '.gov-left,.gov-right{width:48%}' +
        '.gov-title{text-align:center;margin:18px 0}' +
        '.gov-title h2{margin:0 0 6px;font-size:14pt;text-transform:uppercase}' +
        '.gov-sum{margin-bottom:14px;font-size:12pt}' +
        'table{width:100%;border-collapse:collapse;font-size:11.5pt}' +
        'th,td{border:1px solid #222;padding:6px 8px;vertical-align:top}' +
        'th{background:#f1f5f9;font-weight:bold;text-align:center}' +
        '@media print{.no-print{display:none}}' +
        '</style></head><body>' +
        '<div class="no-print" style="margin-bottom:14px;text-align:right">' +
        '<button onclick="window.print()" style="padding:8px 16px;background:#3387fd;color:#fff;border:none;border-radius:6px;font-weight:bold;cursor:pointer">In báo cáo / Lưu PDF</button>' +
        '</div>' +
        '<div class="gov-head">' +
        '<div class="gov-left"><div>THANH TRA TỈNH CAO BẰNG</div><div><strong>' +
        esc(deptLabel.toUpperCase()) +
        '</strong></div><div style="margin-top:3px">———————</div></div>' +
        '<div class="gov-right"><div><strong>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</strong></div><div><strong>Độc lập - Tự do - Hạnh phúc</strong></div><div style="margin-top:3px">———————————————</div></div>' +
        '</div>' +
        '<div class="gov-title">' +
        '<h2>' +
        esc(titleMap[scope] || 'BÁO CÁO THỐNG KÊ') +
        '</h2>' +
        '<div><strong>Kỳ báo cáo: ' +
        esc(range.label) +
        '</strong> <em>(Từ ngày ' +
        formatDateVN(range.start) +
        ' đến ngày ' +
        formatDateVN(range.end) +
        ')</em></div>' +
        '</div>' +
        '<div class="gov-sum">' +
        '<strong>Tổng hợp số liệu trong kỳ:</strong> Tổng số văn bản: <strong>' +
        data.allDocs.length +
        '</strong> (Sổ tham mưu: <strong>' +
        data.docsThamMuu.length +
        '</strong>; Sổ văn bản đi: <strong>' +
        data.docsVbDi.length +
        '</strong>) • Công việc triển khai: <strong>' +
        data.tasks.length +
        '</strong>.' +
        '</div>' +
        tableHtml +
        '</body></html>'
    );
    win.document.close();
  }

  function renderCloudConfigView(container) {
    const canConfig = isAdmin(ui.currentUser) || canManageDept(ui.currentUser, ui.currentUser.deptId);
    const snapshots = SYNC.getSnapshots ? SYNC.getSnapshots() : [];

    const snapshotsHtml =
      snapshots.length === 0
        ? '<div style="padding:20px;text-align:center;color:var(--text-muted);font-size:13px;background:var(--bg-subtle);border-radius:10px;border:1px dashed var(--border-strong)">Chưa có điểm sao lưu nhanh nào trên hệ thống. Bấm <strong>"+ Tạo điểm sao lưu ngay"</strong> để lưu mốc dữ liệu hiện tại.</div>'
        : '<div style="display:flex;flex-direction:column;gap:8px">' +
          snapshots
            .map(function (s) {
              return (
                '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 14px;background:var(--bg-subtle);border:1px solid var(--border-color);border-radius:10px;flex-wrap:wrap">' +
                '<div>' +
                '<div style="font-weight:700;font-size:13px;color:var(--text-main)">' +
                esc(s.label) +
                ' <span style="font-weight:500;color:var(--text-muted)">(' +
                esc(s.createdAt) +
                ')</span></div>' +
                '<div style="font-size:11.5px;color:var(--text-muted);margin-top:2px">' +
                (s.counts ? s.counts.tasks + ' công việc • ' + s.counts.docs + ' văn bản • ' + s.counts.leaves + ' đơn phép • ' + s.counts.users + ' tài khoản' : '') +
                '</div>' +
                '</div>' +
                '<div class="row-actions">' +
                (canConfig
                  ? '<button type="button" class="btn btn-sm btn-secondary" data-restore-snap="' +
                    esc(s.id) +
                    '">Khôi phục</button>' +
                    '<button type="button" class="btn btn-sm btn-danger" data-del-snap="' +
                    esc(s.id) +
                    '">Xóa</button>'
                  : '') +
                '</div>' +
                '</div>'
              );
            })
            .join('') +
          '</div>';

    const html =
      '<div class="page-header">' +
      '<div>' +
      '<h2 class="page-title">Sao lưu & Khôi phục dữ liệu</h2>' +
      '<p class="page-subtitle">Quản lý các bản sao lưu dự phòng và kết xuất tổng hợp dữ liệu của <strong>' +
      esc(getDeptName(ui.scopeDeptId)) +
      '</strong></p>' +
      '</div>' +
      '<div class="page-actions">' +
      '<button type="button" class="btn btn-primary" id="btnCreateSnapshot">+ Tạo điểm sao lưu ngay</button>' +
      '</div>' +
      '</div>' +
      '<div class="form-grid-2">' +
      '<div class="panel">' +
      '<div class="panel-header"><h3 class="panel-title">1. Kết xuất & Khôi phục tệp sao lưu</h3></div>' +
      '<div class="panel-body">' +
      '<p style="margin-top:0;font-size:13px;color:var(--text-secondary);line-height:1.55">Hệ thống tự động lưu trữ mọi thao tác cập nhật văn bản, công việc, nhân sự và lịch nghỉ phép. Bạn có thể tải về tệp <strong>Excel (.xlsx)</strong> nhiều bảng tính để báo cáo hoặc tệp <strong>(.json)</strong> để lưu trữ dự phòng dài hạn.</p>' +
      '<div style="display:flex;flex-direction:column;gap:10px;margin-top:14px">' +
      '<button type="button" class="btn btn-primary" style="justify-content:center;padding:11px 16px" id="btnExportAllExcel">Sao lưu toàn bộ ra tệp Excel (.XLSX)</button>' +
      '<button type="button" class="btn btn-secondary" style="justify-content:center;padding:10px 16px" id="btnBackupJson">Tải tệp sao lưu hệ thống (.JSON)</button>' +
      (canConfig
        ? '<label class="btn btn-secondary" style="justify-content:center;padding:10px 16px;cursor:pointer">Khôi phục dữ liệu từ tệp (.JSON)<input type="file" id="inputRestoreJson" accept=".json" class="hidden"></label>'
        : '') +
      '</div>' +
      '</div>' +
      '</div>' +
      '<div class="panel">' +
      '<div class="panel-header"><h3 class="panel-title">2. Lịch sử điểm sao lưu nhanh (' +
      snapshots.length +
      ')</h3></div>' +
      '<div class="panel-body">' +
      snapshotsHtml +
      '</div>' +
      '</div>' +
      '</div>';

    container.innerHTML = html;

    document.getElementById('btnExportAllExcel').addEventListener('click', exportFullBackupExcel);

    document.getElementById('btnCreateSnapshot').addEventListener('click', function () {
      const label = 'Sao lưu ' + getDeptName(ui.scopeDeptId);
      const res = SYNC.createSnapshot(label, db);
      if (res.ok) {
        showToast('Đã tạo điểm sao lưu dữ liệu thành công!');
        renderCloudConfigView(container);
      } else {
        showToast('Không thể tạo điểm sao lưu: ' + res.message, 'error');
      }
    });

    container.querySelectorAll('[data-restore-snap]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const snapId = btn.getAttribute('data-restore-snap');
        const found = (SYNC.getSnapshots() || []).find(function (s) { return s.id === snapId; });
        if (!found || !found.data) return;
        openConfirmModal({
          title: 'Khôi phục dữ liệu hệ thống',
          message: 'Bạn có chắc chắn muốn khôi phục toàn bộ dữ liệu về mốc sao lưu lúc <strong>' + esc(found.createdAt) + '</strong> không?',
          confirmLabel: 'Khôi phục ngay',
          danger: false,
          onConfirm: function () {
            db = JSON.parse(JSON.stringify(found.data));
            saveAndRender();
            showToast('Đã khôi phục dữ liệu về mốc ' + found.createdAt + '!');
          }
        });
      });
    });

    container.querySelectorAll('[data-del-snap]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const snapId = btn.getAttribute('data-del-snap');
        openConfirmModal({
          title: 'Xóa điểm sao lưu',
          message: 'Xác nhận xóa điểm sao lưu này khỏi danh sách lịch sử?',
          confirmLabel: 'Xóa điểm sao lưu',
          danger: true,
          onConfirm: function () {
            SYNC.deleteSnapshot(snapId);
            renderCloudConfigView(container);
            showToast('Đã xóa điểm sao lưu.');
          }
        });
      });
    });

    document.getElementById('btnBackupJson').addEventListener('click', function () {
      const fileTag = (ui.scopeDeptId === 'ALL' ? 'ToanCoQuan' : ui.scopeDeptId).replace(/[^A-Za-z0-9_-]/g, '_');
      const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'Sao_Luu_ThanhTraCaoBang_' + fileTag + '_' + getTodayISO() + '.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('Đã tải tệp sao lưu dữ liệu (.JSON) thành công.');
    });

    const restoreInput = document.getElementById('inputRestoreJson');
    if (restoreInput) {
      restoreInput.addEventListener('change', function (e) {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = function (ev) {
          try {
            const imported = JSON.parse(ev.target.result);
            if (!Array.isArray(imported.documents) || !Array.isArray(imported.users)) {
              throw new Error('Định dạng tệp sao lưu không hợp lệ.');
            }
            if (!Array.isArray(imported.tasks)) {
              imported.tasks = SEED.INITIAL_TASKS || [];
            }
            db = imported;
            saveAndRender();
            showToast('Đã khôi phục dữ liệu hệ thống từ tệp sao lưu thành công!');
          } catch (err) {
            showToast('Không thể đọc tệp sao lưu: ' + err.message, 'error');
          }
        };
        reader.readAsText(file);
      });
    }
  }

  /* ========================================================================
     8. TAB "CÁ NHÂN" TRÊN ĐIỆN THOẠI (MOBILE HUB)
     ======================================================================== */

  function renderMobileProfileHub(container) {
    const u = ui.currentUser;
    const myTasks = (db.tasks || []).filter(function (t) { return isTaskMine(t, u) && t.status !== 'Đã xử lý'; });
    const myDocs = db.documents.filter(function (d) { return isDocMine(d, u) && d.status !== 'Đã xử lý'; });
    const remLeave = calcRemainingAnnualLeave(u);

    const html =
      '<div class="panel">' +
      '<div class="panel-body" style="display:flex;align-items:center;gap:14px">' +
      '<div class="user-avatar-sm" style="width:52px;height:52px;font-size:18px;background:var(--brand-primary-light);color:var(--brand-primary-dark)">' +
      esc(isAdmin(u) ? 'AD' : getInitials(u.fullName)) +
      '</div>' +
      '<div style="flex:1">' +
      '<div style="font-size:16px;font-weight:800;color:var(--text-main)">' +
      (isAdmin(u) ? 'Admin' : 'Đ/c ' + esc(u.fullName)) +
      '</div>' +
      '<div style="font-size:13px;font-weight:600;color:var(--brand-primary-dark)">' +
      (isAdmin(u) ? 'Hệ thống quản lý văn bản, nội bộ' : esc(u.title) + ' • ' + esc(getDeptName(u.deptId))) +
      '</div>' +
      '<div style="font-size:12px;color:var(--text-muted);margin-top:2px">Công việc đang xử lý: <strong>' +
      myTasks.length +
      '</strong> • Văn bản: <strong>' +
      myDocs.length +
      '</strong> • Phép còn: <strong>' +
      remLeave +
      ' ngày</strong></div>' +
      '</div>' +
      '</div>' +
      '</div>' +
      '<div class="panel">' +
      '<div class="panel-header"><h3 class="panel-title">Tiện ích & Quản trị đơn vị</h3></div>' +
      '<div class="panel-body" style="display:flex;flex-direction:column;gap:10px">' +
      '<button type="button" class="btn btn-secondary" style="justify-content:space-between;padding:12px 14px" id="mobGoKanban"><span>Phân công & Xuất Excel công việc (' +
      myTasks.length +
      ' việc của tôi)</span><span>→</span></button>' +
      '<button type="button" class="btn btn-secondary" style="justify-content:space-between;padding:12px 14px" id="mobGoMyTasks"><span>Văn bản tôi tham mưu (' +
      myDocs.length +
      ' đang xử lý)</span><span>→</span></button>' +
      '<button type="button" class="btn btn-secondary" style="justify-content:space-between;padding:12px 14px" id="mobGoStaff"><span>Quản lý Nhân sự & Tài khoản</span><span>→</span></button>' +
      '<button type="button" class="btn btn-secondary" style="justify-content:space-between;padding:12px 14px" id="mobChangePwdBtn"><span>Đổi mật khẩu tài khoản</span><span>→</span></button>' +
      '<button type="button" class="btn btn-secondary" style="justify-content:space-between;padding:12px 14px" id="mobGoCloud"><span>Sao lưu & Khôi phục dữ liệu</span><span>→</span></button>' +
      '<button type="button" class="btn btn-danger" style="justify-content:center;padding:12px 14px;margin-top:6px" id="mobLogoutBtn">Đăng xuất khỏi hệ thống</button>' +
      '</div>' +
      '</div>';

    container.innerHTML = html;

    document.getElementById('mobGoMyTasks').addEventListener('click', function () {
      ui.onlyMyTasks = true;
      switchTab('documents');
    });
    document.getElementById('mobGoKanban').addEventListener('click', function () {
      switchTab('tasks');
    });
    document.getElementById('mobGoStaff').addEventListener('click', function () {
      switchTab('staff');
    });
    document.getElementById('mobChangePwdBtn').addEventListener('click', function () {
      openChangePasswordModal(ui.currentUser);
    });
    document.getElementById('mobGoCloud').addEventListener('click', function () {
      switchTab('cloud');
    });
    document.getElementById('mobLogoutBtn').addEventListener('click', logout);
  }

  /* ========================================================================
     KHỞI ĐỘNG HỆ THỐNG & SỰ KIỆN ĐĂNG NHẬP
     ======================================================================== */

  function bindGlobalEvents() {
    // Form đăng nhập chuẩn
    const loginForm = document.getElementById('loginForm');
    loginForm.addEventListener('submit', function (e) {
      e.preventDefault();
      const uname = document.getElementById('loginUsername').value.trim().toLowerCase();
      const pwd = document.getElementById('loginPassword').value;
      const remember = document.getElementById('loginRemember').checked;

      const user = db.users.find(function (u) {
        return u.username.toLowerCase() === uname && u.password === pwd;
      });

      if (!user) {
        showToast('Tên đăng nhập hoặc mật khẩu không chính xác!', 'error');
        return;
      }
      if (user.active === false) {
        showToast('Tài khoản này đang bị tạm khóa bởi Trưởng phòng / Admin.', 'error');
        return;
      }

      applyLoginUser(user, remember, true);
      ui.activeTab = 'dashboard';
      renderShell();
      showToast(isAdmin(user) ? 'Đăng nhập hệ thống thành công!' : 'Xin chào Đ/c ' + user.fullName + ' (' + user.title + ')');
    });

    // Menu Sidebar Desktop & Bottom Nav Mobile
    document.querySelectorAll('[data-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchTab(btn.getAttribute('data-tab'));
      });
    });

    document.getElementById('headerLogoutBtn').addEventListener('click', logout);
    const userChipEl = document.getElementById('headerUserChip');
    if (userChipEl) {
      userChipEl.addEventListener('click', function () {
        if (ui.currentUser) openChangePasswordModal(ui.currentUser);
      });
    }

    // Đóng Modal (nút Đóng, click nền hoặc phím Escape)
    document.getElementById('appModalClose').addEventListener('click', closeModal);
    document.getElementById('appModalBackdrop').addEventListener('click', function (e) {
      if (e.target.id === 'appModalBackdrop') closeModal();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeModal();
    });

    // Khởi tạo lắng nghe đồng bộ Firebase thời gian thực
    let lastAppliedTs = 0;
    let shownPermWarn = false;
    SYNC.initSyncListeners({
      getCurrentState: function () {
        return db;
      },
      onRemoteUpdate: function (newState) {
        if (newState && newState.updatedAt && newState.updatedAt === lastAppliedTs) {
          return;
        }
        lastAppliedTs = (newState && newState.updatedAt) || Date.now();
        db = newState;

        if (ui.currentUser) {
          const refreshedUser = (db.users || []).find(function (u) {
            return u.id === ui.currentUser.id;
          });
          if (!refreshedUser || refreshedUser.active === false) {
            logout();
            showToast('Phiên đăng nhập đã kết thúc do tài khoản thay đổi.', 'warn');
            return;
          }
          ui.currentUser = refreshedUser;
          renderAppChrome();

          // Giữ nguyên nội dung đang gõ trong ô Chat nếu có tin nhắn mới đến cùng lúc
          const modalOpen = !document.getElementById('appModalBackdrop').classList.contains('hidden');
          if (!modalOpen) {
            const chatBox = document.getElementById('chatMessageInput');
            const draftChat = chatBox ? chatBox.value : null;
            const hadChatFocus = chatBox && document.activeElement === chatBox;
            renderActiveView();
            if (draftChat !== null) {
              const newChatBox = document.getElementById('chatMessageInput');
              if (newChatBox) {
                newChatBox.value = draftChat;
                if (hadChatFocus) newChatBox.focus();
              }
            }
          }
        }
      },
      onSyncStatus: function (info) {
        ui.syncInfo = info;
        const syncDotEl = document.getElementById('headerSyncDot');
        const syncLabelEl = document.getElementById('headerSyncLabel');
        if (syncDotEl && syncLabelEl && info) {
          syncDotEl.className = 'sync-pill' + (info.status === 'online' ? ' online' : info.status === 'error' ? ' error' : '');
          syncLabelEl.textContent = info.status === 'online' ? 'Đồng bộ' : info.status === 'connecting' ? 'Đang nối...' : 'Đã lưu';
          syncDotEl.title = info.detail || '';
        }
        if (
          info &&
          info.status === 'error' &&
          !shownPermWarn &&
          String(info.detail || '').toLowerCase().indexOf('permission') !== -1
        ) {
          shownPermWarn = true;
          showToast('Cần bấm Publish ở mục Rules trên Firebase để bật đồng bộ đa thiết bị.', 'warn');
        }
      }
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    bindGlobalEvents();
    restoreSession();
    renderShell();
  });
})(window, document);
