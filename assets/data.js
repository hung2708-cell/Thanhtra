/* ==========================================================================
   DỮ LIỆU NỀN & QUY TẮC PHÂN LOẠI NGẦM VĂN BẢN (THANH TRA TỈNH CAO BẰNG - 2026)
   Tích hợp sẵn dữ liệu thực tế năm 2026 của Phòng Nghiệp vụ IV (NV.IV)
   ========================================================================== */

(function (window) {
  'use strict';

  // 5 Mức Chức danh chuẩn theo quy định cho cán bộ cấp Phòng
  const CHUC_DANH_PHONG = [
    'Trưởng phòng',
    'Phó trưởng phòng',
    'Thanh tra viên chính',
    'Thanh tra viên',
    'Chuyên viên'
  ];

  // Các loại nghỉ phép / công tác
  const LOAI_NGHI_PHEP = [
    { code: 'annual', label: 'Nghỉ phép năm', deductQuota: true, short: 'P' },
    { code: 'personal', label: 'Nghỉ việc riêng', deductQuota: false, short: 'VR' },
    { code: 'sick', label: 'Nghỉ ốm/thai sản', deductQuota: false, short: 'Ô' },
    { code: 'trip', label: 'Đi công tác/học tập', deductQuota: false, short: 'CT' }
  ];

  // Phân loại nhóm công việc chuyên môn của phòng
  const LOAI_CONG_VIEC = [
    'Đoàn thanh tra',
    'Tham mưu văn bản',
    'Giải quyết KNTC',
    'Phòng, chống tham nhũng',
    'Theo dõi sau thanh tra',
    'Tổng hợp - Nội vụ phòng'
  ];

  /**
   * Tự động nhận diện Loại văn bản từ Số / Ký hiệu
   * Tham chiếu ngầm theo Nghị định 30/2020/NĐ-CP & đặc thù ngành Thanh tra:
   * - TTr là viết tắt cơ quan ban hành (Thanh tra), NV.IV là đơn vị soạn thảo (Phòng Nghiệp vụ IV).
   * - Ký hiệu dạng .../TTr-NV.IV hoặc .../NV.IV (không có chữ viết tắt loại VB ngay sau dấu '/') -> Công văn.
   * - Có viết tắt loại văn bản ngay sau dấu '/':
   *   /BC- -> Báo cáo, /QĐ- -> Quyết định, /TB- -> Thông báo, /BB- -> Biên bản,
   *   /CTr- -> Chương trình, /KH- -> Kế hoạch, /GUQ- -> Giấy ủy quyền,
   *   /KL- -> Kết luận, /PĐX- -> Phiếu đề xuất.
   */
  function classifyDocBySymbol(symbol) {
    if (!symbol || typeof symbol !== 'string') return 'Công văn';
    const clean = symbol.trim();
    const slashIdx = clean.indexOf('/');
    if (slashIdx === -1) return 'Công văn';

    const afterSlash = clean.slice(slashIdx + 1).trim();
    if (!afterSlash) return 'Công văn';

    // Kiểm tra các tiền tố loại văn bản đứng ngay sau dấu "/"
    const prefixRules = [
      { regex: /^BC-/i, type: 'Báo cáo' },
      { regex: /^QĐ-/i, type: 'Quyết định' },
      { regex: /^QD-/i, type: 'Quyết định' },
      { regex: /^TB-/i, type: 'Thông báo' },
      { regex: /^BB-/i, type: 'Biên bản' },
      { regex: /^CTr-/i, type: 'Chương trình' },
      { regex: /^KH-/i, type: 'Kế hoạch' },
      { regex: /^GUQ-/i, type: 'Giấy ủy quyền' },
      { regex: /^KL-/i, type: 'Kết luận' },
      { regex: /^PĐX-/i, type: 'Phiếu đề xuất' },
      { regex: /^PDX-/i, type: 'Phiếu đề xuất' },
      { regex: /^GM-/i, type: 'Giấy mời' },
      { regex: /^HD-/i, type: 'Hướng dẫn' },
      { regex: /^CT-/i, type: 'Chỉ thị' }
    ];

    for (let i = 0; i < prefixRules.length; i++) {
      if (prefixRules[i].regex.test(afterSlash)) {
        return prefixRules[i].type;
      }
    }

    // Trường hợp đặc biệt: Tờ trình của Thanh tra ký hiệu /TTr-TTr hoặc /TTr-UBND
    // Còn /TTr-NV.IV, /TTr-NV.I, /TTr-VP, /TTr, /NV.IV là CÔNG VĂN (TTr = Thanh tra)
    if (/^TTr-(TTr|UBND)\b/i.test(afterSlash)) {
      return 'Tờ trình';
    }

    // Mặc định chuẩn NĐ 30 cho .../TTr-NV.IV, .../NV.IV, .../TTr-VP... -> Công văn
    return 'Công văn';
  }

  // Danh sách Phòng / Ban trực thuộc Thanh tra tỉnh Cao Bằng
  const INITIAL_DEPARTMENTS = [
    {
      id: 'NV.IV',
      code: 'NV.IV',
      name: 'Phòng Nghiệp vụ IV',
      description: 'Thanh tra giải quyết KNTC, PCTN và thanh tra kinh tế - xã hội theo địa bàn, lĩnh vực phân công',
      phone: '0206.3852.404'
    },
    {
      id: 'NV.I',
      code: 'NV.I',
      name: 'Phòng Nghiệp vụ I',
      description: 'Thanh tra lĩnh vực đầu tư xây dựng, tài chính ngân sách và quản lý đất đai',
      phone: '0206.3852.401'
    },
    {
      id: 'NV.II',
      code: 'NV.II',
      name: 'Phòng Nghiệp vụ II',
      description: 'Thanh tra hành chính, tiếp công dân và xử lý đơn thư khiếu nại, tố cáo',
      phone: '0206.3852.402'
    },
    {
      id: 'NV.III',
      code: 'NV.III',
      name: 'Phòng Nghiệp vụ III',
      description: 'Công tác phòng, chống tham nhũng, tiêu cực và giám sát, thẩm định sau thanh tra',
      phone: '0206.3852.403'
    },
    {
      id: 'VP',
      code: 'VP',
      name: 'Văn phòng',
      description: 'Tham mưu tổng hợp, hành chính - quản trị, tổ chức cán bộ và chuyển đổi số cơ quan',
      phone: '0206.3852.400'
    }
  ];

  // Danh sách Tài khoản & Nhân sự (bao gồm đầy đủ 8 cán bộ Phòng NV.IV với liên kết Tên ngắn)
  const INITIAL_USERS = [
    {
      id: 'u_admin',
      username: 'admin',
      password: '123',
      fullName: 'Hoàng Văn Thái',
      title: 'Chánh Thanh tra tỉnh',
      role: 'admin',
      deptId: 'ALL',
      shortNames: ['Lãnh đạo tỉnh', 'Chánh Thanh tra'],
      annualQuota: 15,
      usedLeaveBase: 2,
      active: true,
      isAuthorizedDeputy: false
    },
    // --- PHÒNG NGHIỆP VỤ IV (8 Nhân sự thực tế) ---
    {
      id: 'u_tuananh',
      username: 'tuananh',
      password: '123',
      fullName: 'Nguyễn Tuấn Anh',
      title: 'Trưởng phòng',
      role: 'dept_head',
      deptId: 'NV.IV',
      shortNames: ['Tuấn Anh', 'T.Anh'],
      annualQuota: 15,
      usedLeaveBase: 2,
      active: true,
      isAuthorizedDeputy: true
    },
    {
      id: 'u_hung',
      username: 'hung',
      password: '123',
      fullName: 'La Văn Hùng',
      title: 'Phó trưởng phòng',
      role: 'staff',
      deptId: 'NV.IV',
      shortNames: ['Hùng'],
      annualQuota: 14,
      usedLeaveBase: 2,
      active: true,
      isAuthorizedDeputy: true // Phó Trưởng phòng được ủy quyền quản lý & duyệt phép
    },
    {
      id: 'u_luong',
      username: 'luong',
      password: '123',
      fullName: 'Nông Văn Lượng',
      title: 'Thanh tra viên chính',
      role: 'staff',
      deptId: 'NV.IV',
      shortNames: ['Lượng'],
      annualQuota: 14,
      usedLeaveBase: 1,
      active: true,
      isAuthorizedDeputy: false
    },
    {
      id: 'u_thuy',
      username: 'thuy',
      password: '123',
      fullName: 'Hoàng Thị Thủy',
      title: 'Thanh tra viên chính',
      role: 'staff',
      deptId: 'NV.IV',
      shortNames: ['Thủy'],
      annualQuota: 14,
      usedLeaveBase: 2,
      active: true,
      isAuthorizedDeputy: false
    },
    {
      id: 'u_hieu',
      username: 'hieu',
      password: '123',
      fullName: 'Đàm Minh Hiếu',
      title: 'Thanh tra viên',
      role: 'staff',
      deptId: 'NV.IV',
      shortNames: ['Hiếu'],
      annualQuota: 12,
      usedLeaveBase: 1,
      active: true,
      isAuthorizedDeputy: false
    },
    {
      id: 'u_my',
      username: 'my',
      password: '123',
      fullName: 'Bế Trà My',
      title: 'Thanh tra viên',
      role: 'staff',
      deptId: 'NV.IV',
      shortNames: ['My'],
      annualQuota: 12,
      usedLeaveBase: 1,
      active: true,
      isAuthorizedDeputy: false
    },
    {
      id: 'u_duy',
      username: 'duy',
      password: '123',
      fullName: 'Trần Quốc Duy',
      title: 'Thanh tra viên',
      role: 'staff',
      deptId: 'NV.IV',
      shortNames: ['Duy'],
      annualQuota: 12,
      usedLeaveBase: 2,
      active: true,
      isAuthorizedDeputy: false
    },
    {
      id: 'u_huong',
      username: 'huong',
      password: '123',
      fullName: 'Lý Thu Hường',
      title: 'Chuyên viên',
      role: 'staff',
      deptId: 'NV.IV',
      shortNames: ['Hường'],
      annualQuota: 12,
      usedLeaveBase: 1,
      active: true,
      isAuthorizedDeputy: false
    },
    // --- NHÂN SỰ MẪU CÁC PHÒNG KHÁC ĐỂ ADMIN GIÁM SÁT TOÀN CƠ QUAN ---
    {
      id: 'u_nv1_head',
      username: 'truongphong_nv1',
      password: '123',
      fullName: 'Đặng Quốc Khánh',
      title: 'Trưởng phòng',
      role: 'dept_head',
      deptId: 'NV.I',
      shortNames: ['Khánh'],
      annualQuota: 15,
      usedLeaveBase: 3,
      active: true,
      isAuthorizedDeputy: true
    },
    {
      id: 'u_nv1_staff',
      username: 'linh_nv1',
      password: '123',
      fullName: 'Triệu Mai Linh',
      title: 'Thanh tra viên',
      role: 'staff',
      deptId: 'NV.I',
      shortNames: ['Linh'],
      annualQuota: 12,
      usedLeaveBase: 2,
      active: true,
      isAuthorizedDeputy: false
    },
    {
      id: 'u_vp_head',
      username: 'chanhvp',
      password: '123',
      fullName: 'Ma Thị Bích Ngọc',
      title: 'Trưởng phòng',
      role: 'dept_head',
      deptId: 'VP',
      shortNames: ['Ngọc'],
      annualQuota: 15,
      usedLeaveBase: 2,
      active: true,
      isAuthorizedDeputy: true
    }
  ];

  // Dữ liệu Sổ văn bản năm 2026 (Phòng Nghiệp vụ IV + dữ liệu mẫu liên phòng)
  // Lưu ý: Trường drafterRaw cố ý chứa "Tên ngắn" (Tuấn Anh, My, Thủy, Hiếu, Duy, Hường, Hùng, Lượng)
  // để minh họa tính năng tự động đồng bộ Tên ngắn -> "Đ/c Họ tên – Chức danh"
  const rawDocs = [
    // THÁNG 01/2026
    {
      id: 'doc_2026_01',
      deptId: 'NV.IV',
      book: 'tham_muu',
      symbol: '08/KH-TTr',
      issueDate: '2026-01-09',
      deadline: '2026-01-15',
      summary: 'Kế hoạch triển khai nhiệm vụ thanh tra, giải quyết khiếu nại tố cáo quý I năm 2026 trên địa bàn phụ trách Phòng Nghiệp vụ IV',
      recipient: 'UBND tỉnh Cao Bằng; Lãnh đạo Thanh tra tỉnh',
      drafterRaw: 'Tuấn Anh',
      urgency: 'Thường',
      status: 'Đã xử lý',
      note: 'Đã ban hành và triển khai tới các tổ công tác'
    },
    {
      id: 'doc_2026_02',
      deptId: 'NV.IV',
      book: 'van_ban_di',
      symbol: '02/CTr-NV.IV',
      issueDate: '2026-01-12',
      deadline: '2026-01-18',
      summary: 'Chương trình công tác trọng tâm năm 2026 của Phòng Nghiệp vụ IV',
      recipient: 'Chánh Thanh tra tỉnh; Cán bộ Phòng NV.IV',
      drafterRaw: 'Hùng',
      urgency: 'Thường',
      status: 'Đã xử lý',
      note: '100% cán bộ trong phòng đã ký nhận nhiệm vụ'
    },
    {
      id: 'doc_2026_03',
      deptId: 'NV.IV',
      book: 'tham_muu',
      symbol: '24/TTr-NV.IV',
      issueDate: '2026-01-22',
      deadline: '2026-01-28',
      summary: 'V/v đề nghị cung cấp hồ sơ, tài liệu phục vụ khảo sát nắm tình hình quản lý ngân sách tại huyện Hòa An',
      recipient: 'UBND huyện Hòa An',
      drafterRaw: 'Lượng',
      urgency: 'Thường',
      status: 'Đã xử lý',
      note: 'Đơn vị đã gửi đủ hồ sơ đúng hạn'
    },

    // THÁNG 02/2026
    {
      id: 'doc_2026_04',
      deptId: 'NV.IV',
      book: 'tham_muu',
      symbol: '41/QĐ-TTr',
      issueDate: '2026-02-05',
      deadline: '2026-02-10',
      summary: 'Quyết định thanh tra trách nhiệm việc thực hiện pháp luật về thanh tra, tiếp công dân và PCTN tại UBND huyện Nguyên Bình',
      recipient: 'UBND huyện Nguyên Bình; Đoàn thanh tra',
      drafterRaw: 'Tuấn Anh',
      urgency: 'Khẩn',
      status: 'Đã xử lý',
      note: 'Công bố Quyết định ngày 12/02/2026'
    },
    {
      id: 'doc_2026_05',
      deptId: 'NV.IV',
      book: 'van_ban_di',
      symbol: '06/KH-NV.IV',
      issueDate: '2026-02-09',
      deadline: '2026-02-14',
      summary: 'Kế hoạch tiến hành thanh tra trực tiếp của Đoàn thanh tra theo Quyết định số 41/QĐ-TTr',
      recipient: 'Trưởng đoàn thanh tra; Các thành viên Đoàn',
      drafterRaw: 'Thủy',
      urgency: 'Thường',
      status: 'Đã xử lý',
      note: ''
    },
    {
      id: 'doc_2026_06',
      deptId: 'NV.IV',
      book: 'van_ban_di',
      symbol: '09/NV.IV',
      issueDate: '2026-02-24',
      deadline: '2026-02-27',
      summary: 'V/v phối hợp rà soát số liệu báo cáo định kỳ công tác phòng, chống tham nhũng tháng 02/2026',
      recipient: 'Văn phòng Thanh tra tỉnh',
      drafterRaw: 'Hường',
      urgency: 'Thường',
      status: 'Đã xử lý',
      note: ''
    },

    // THÁNG 03/2026
    {
      id: 'doc_2026_07',
      deptId: 'NV.IV',
      book: 'tham_muu',
      symbol: '79/TTr-NV.IV',
      issueDate: '2026-03-06',
      deadline: '2026-03-13',
      summary: 'V/v đôn đốc giải trình làm rõ một số nội dung quản lý dự án đầu tư xây dựng cơ bản giai đoạn 2024-2025',
      recipient: 'Ban QLDA đầu tư và xây dựng huyện Nguyên Bình',
      drafterRaw: 'Hiếu',
      urgency: 'Khẩn',
      status: 'Đã xử lý',
      note: 'Đã nhận báo cáo giải trình bổ sung'
    },
    {
      id: 'doc_2026_08',
      deptId: 'NV.IV',
      book: 'van_ban_di',
      symbol: '14/BB-NV.IV',
      issueDate: '2026-03-18',
      deadline: '2026-03-20',
      summary: 'Biên bản làm việc xác minh thực địa công trình đường giao thông nông thôn xã Vũ Minh',
      recipient: 'Lưu hồ sơ Đoàn thanh tra; UBND xã Vũ Minh',
      drafterRaw: 'Duy',
      urgency: 'Thường',
      status: 'Đã xử lý',
      note: ''
    },
    {
      id: 'doc_2026_09',
      deptId: 'NV.IV',
      book: 'tham_muu',
      symbol: '96/BC-TTr',
      issueDate: '2026-03-26',
      deadline: '2026-03-30',
      summary: 'Báo cáo kết quả công tác thanh tra, giải quyết khiếu nại, tố cáo Quý I năm 2026 thuộc lĩnh vực Phòng NV.IV',
      recipient: 'Thanh tra Chính phủ; UBND tỉnh Cao Bằng',
      drafterRaw: 'My',
      urgency: 'Thường',
      status: 'Đã xử lý',
      note: ''
    },

    // THÁNG 04/2026
    {
      id: 'doc_2026_10',
      deptId: 'NV.IV',
      book: 'tham_muu',
      symbol: '118/KL-TTr',
      issueDate: '2026-04-08',
      deadline: '2026-04-15',
      summary: 'Kết luận thanh tra trách nhiệm việc thực hiện pháp luật về thanh tra, tiếp công dân và PCTN tại UBND huyện Nguyên Bình',
      recipient: 'UBND tỉnh; UBND huyện Nguyên Bình',
      drafterRaw: 'Tuấn Anh',
      urgency: 'Khẩn',
      status: 'Đã xử lý',
      note: 'Đã công khai Kết luận thanh tra theo quy định'
    },
    {
      id: 'doc_2026_11',
      deptId: 'NV.IV',
      book: 'tham_muu',
      symbol: '125/TB-TTr',
      issueDate: '2026-04-14',
      deadline: '2026-04-18',
      summary: 'Thông báo Kết luận thanh tra số 118/KL-TTr của Chánh Thanh tra tỉnh Cao Bằng',
      recipient: 'Cổng TTĐT Thanh tra tỉnh; UBND huyện Nguyên Bình',
      drafterRaw: 'Thủy',
      urgency: 'Thường',
      status: 'Đã xử lý',
      note: ''
    },
    {
      id: 'doc_2026_12',
      deptId: 'NV.IV',
      book: 'van_ban_di',
      symbol: '19/PĐX-NV.IV',
      issueDate: '2026-04-22',
      deadline: '2026-04-25',
      summary: 'Phiếu đề xuất cử cán bộ tham gia lớp bồi dưỡng nghiệp vụ Thanh tra viên chính năm 2026',
      recipient: 'Lãnh đạo Thanh tra tỉnh; Văn phòng',
      drafterRaw: 'Hường',
      urgency: 'Thường',
      status: 'Đã xử lý',
      note: ''
    },

    // THÁNG 05/2026
    {
      id: 'doc_2026_13',
      deptId: 'NV.IV',
      book: 'tham_muu',
      symbol: '152/QĐ-TTr',
      issueDate: '2026-05-06',
      deadline: '2026-05-12',
      summary: 'Quyết định thành lập Tổ xác minh nội dung đơn khiếu nại về bồi thường giải phóng mặt bằng tại huyện Quảng Hòa',
      recipient: 'UBND huyện Quảng Hòa; Tổ xác minh',
      drafterRaw: 'Hùng',
      urgency: 'Khẩn',
      status: 'Đã xử lý',
      note: ''
    },
    {
      id: 'doc_2026_14',
      deptId: 'NV.IV',
      book: 'tham_muu',
      symbol: '164/GUQ-TTr',
      issueDate: '2026-05-14',
      deadline: '2026-05-16',
      summary: 'Giấy ủy quyền chủ trì buổi đối thoại giải quyết khiếu nại lần hai đối với hộ ông Nông Văn B tại huyện Quảng Hòa',
      recipient: 'Phó Chánh Thanh tra tỉnh; Phòng NV.IV',
      drafterRaw: 'Lượng',
      urgency: 'Thường',
      status: 'Đã xử lý',
      note: ''
    },
    {
      id: 'doc_2026_15',
      deptId: 'NV.IV',
      book: 'van_ban_di',
      symbol: '25/BB-NV.IV',
      issueDate: '2026-05-25',
      deadline: '2026-05-27',
      summary: 'Biên bản đối thoại giải quyết khiếu nại về phương án hỗ trợ tái định cư tại thị trấn Quảng Uyên',
      recipient: 'Hồ sơ giải quyết KNTC; Người khiếu nại',
      drafterRaw: 'My',
      urgency: 'Thường',
      status: 'Đã xử lý',
      note: ''
    },

    // THÁNG 06/2026
    {
      id: 'doc_2026_16',
      deptId: 'NV.IV',
      book: 'tham_muu',
      symbol: '198/BC-TTr',
      issueDate: '2026-06-08',
      deadline: '2026-06-15',
      summary: 'Báo cáo kết quả xác minh nội dung khiếu nại và kiến nghị biện pháp giải quyết trình Chủ tịch UBND tỉnh',
      recipient: 'Chủ tịch UBND tỉnh Cao Bằng',
      drafterRaw: 'Lượng',
      urgency: 'Khẩn',
      status: 'Đã xử lý',
      note: 'UBND tỉnh đã ban hành Quyết định giải quyết KN lần 2'
    },
    {
      id: 'doc_2026_17',
      deptId: 'NV.IV',
      book: 'van_ban_di',
      symbol: '31/BC-NV.IV',
      issueDate: '2026-06-19',
      deadline: '2026-06-24',
      summary: 'Báo cáo sơ kết công tác 6 tháng đầu năm 2026 và phương hướng nhiệm vụ 6 tháng cuối năm của Phòng Nghiệp vụ IV',
      recipient: 'Chánh Thanh tra tỉnh; Văn phòng',
      drafterRaw: 'Hường',
      urgency: 'Thường',
      status: 'Đã xử lý',
      note: ''
    },
    {
      id: 'doc_2026_18',
      deptId: 'NV.IV',
      book: 'tham_muu',
      symbol: '215/TTr-NV.IV',
      issueDate: '2026-06-26',
      deadline: '2026-06-30',
      summary: 'V/v tham gia ý kiến dự thảo Quy chế phối hợp trong công tác tiếp công dân và xử lý đơn thư trên địa bàn tỉnh',
      recipient: 'Ban Nội chính Tỉnh ủy; Văn phòng UBND tỉnh',
      drafterRaw: 'Thủy',
      urgency: 'Thường',
      status: 'Đã xử lý',
      note: ''
    },

    // THÁNG 07/2026
    {
      id: 'doc_2026_19',
      deptId: 'NV.IV',
      book: 'tham_muu',
      symbol: '242/QĐ-TTr',
      issueDate: '2026-07-07',
      deadline: '2026-07-14',
      summary: 'Quyết định thanh tra việc quản lý, sử dụng kinh phí sự nghiệp giáo dục và mua sắm thiết bị tại huyện Trùng Khánh',
      recipient: 'UBND huyện Trùng Khánh; Phòng GD&ĐT Trùng Khánh',
      drafterRaw: 'Hùng',
      urgency: 'Khẩn',
      status: 'Đã xử lý',
      note: ''
    },
    {
      id: 'doc_2026_20',
      deptId: 'NV.IV',
      book: 'van_ban_di',
      symbol: '36/NV.IV',
      issueDate: '2026-07-16',
      deadline: '2026-07-22',
      summary: 'V/v đề nghị báo cáo tình hình thực hiện kiến nghị sau thanh tra đợt 1 năm 2026',
      recipient: 'UBND huyện Nguyên Bình; Các đơn vị liên quan',
      drafterRaw: 'Hiếu',
      urgency: 'Thường',
      status: 'Đã xử lý',
      note: ''
    },
    {
      id: 'doc_2026_21',
      deptId: 'NV.IV',
      book: 'van_ban_di',
      symbol: '39/TB-NV.IV',
      issueDate: '2026-07-27',
      deadline: '2026-07-30',
      summary: 'Thông báo lịch làm việc của Tổ công tác kiểm tra hồ sơ quyết toán tại các trường trực thuộc huyện Trùng Khánh',
      recipient: 'Phòng Tài chính - Kế hoạch huyện Trùng Khánh',
      drafterRaw: 'Duy',
      urgency: 'Thường',
      status: 'Đã xử lý',
      note: ''
    },

    // THÁNG 08/2026
    {
      id: 'doc_2026_22',
      deptId: 'NV.IV',
      book: 'tham_muu',
      symbol: '278/TTr-NV.IV',
      issueDate: '2026-08-10',
      deadline: '2026-08-18',
      summary: 'V/v hướng dẫn nghiệp vụ kê khai tài sản, thu nhập hàng năm và kê khai bổ sung năm 2026 đối với người có chức vụ, quyền hạn',
      recipient: 'Các Sở, ban, ngành; UBND các huyện, thành phố',
      drafterRaw: 'My',
      urgency: 'Thường',
      status: 'Đã xử lý',
      note: ''
    },
    {
      id: 'doc_2026_23',
      deptId: 'NV.IV',
      book: 'van_ban_di',
      symbol: '44/BB-NV.IV',
      issueDate: '2026-08-21',
      deadline: '2026-08-25',
      summary: 'Biên bản bàn giao hồ sơ, chứng từ kế toán phục vụ Đoàn thanh tra theo Quyết định số 242/QĐ-TTr',
      recipient: 'Đoàn thanh tra; Đơn vị được thanh tra',
      drafterRaw: 'Hiếu',
      urgency: 'Thường',
      status: 'Đã xử lý',
      note: ''
    },

    // THÁNG 09/2026
    {
      id: 'doc_2026_24',
      deptId: 'NV.IV',
      book: 'tham_muu',
      symbol: '312/KL-TTr',
      issueDate: '2026-09-09',
      deadline: '2026-09-16',
      summary: 'Kết luận thanh tra việc quản lý, sử dụng kinh phí sự nghiệp giáo dục và mua sắm thiết bị tại huyện Trùng Khánh',
      recipient: 'UBND tỉnh Cao Bằng; UBND huyện Trùng Khánh',
      drafterRaw: 'Hùng',
      urgency: 'Khẩn',
      status: 'Đã xử lý',
      note: 'Thu hồi nộp NSNN 185 triệu đồng sai phạm'
    },
    {
      id: 'doc_2026_25',
      deptId: 'NV.IV',
      book: 'tham_muu',
      symbol: '329/BC-TTr',
      issueDate: '2026-09-24',
      deadline: '2026-09-29',
      summary: 'Báo cáo kết quả công tác thanh tra, tiếp công dân, giải quyết KNTC và PCTN 9 tháng đầu năm 2026 (phần Phòng NV.IV)',
      recipient: 'UBND tỉnh; Thanh tra Chính phủ',
      drafterRaw: 'Thủy',
      urgency: 'Thường',
      status: 'Đã xử lý',
      note: ''
    },
    {
      id: 'doc_2026_26',
      deptId: 'NV.IV',
      book: 'van_ban_di',
      symbol: '50/PĐX-NV.IV',
      issueDate: '2026-09-28',
      deadline: '2026-10-02',
      summary: 'Phiếu đề xuất trang bị bổ sung máy quét tài liệu tốc độ cao phục vụ số hóa hồ sơ thanh tra năm 2026',
      recipient: 'Văn phòng Thanh tra tỉnh',
      drafterRaw: 'Hường',
      urgency: 'Thường',
      status: 'Đã xử lý',
      note: ''
    },

    // THÁNG 10/2026
    {
      id: 'doc_2026_27',
      deptId: 'NV.IV',
      book: 'tham_muu',
      symbol: '365/KH-TTr',
      issueDate: '2026-10-08',
      deadline: '2026-10-16',
      summary: 'Kế hoạch khảo sát, xây dựng định hướng chương trình thanh tra năm 2027 đối với các địa bàn thuộc Phòng Nghiệp vụ IV',
      recipient: 'Chánh Thanh tra tỉnh; Thanh tra các sở, huyện',
      drafterRaw: 'Tuấn Anh',
      urgency: 'Khẩn',
      status: 'Đã xử lý',
      note: 'Tránh chồng chéo với Kiểm toán Nhà nước'
    },
    {
      id: 'doc_2026_28',
      deptId: 'NV.IV',
      book: 'tham_muu',
      symbol: '381/TTr-NV.IV',
      issueDate: '2026-10-20',
      deadline: '2026-10-28',
      summary: 'V/v rà soát danh mục các cuộc thanh tra kinh tế - xã hội dự kiến đưa vào Kế hoạch thanh tra năm 2027',
      recipient: 'UBND các huyện Bảo Lạc, Hà Quảng, Thạch An',
      drafterRaw: 'Lượng',
      urgency: 'Thường',
      status: 'Đã xử lý',
      note: ''
    },
    {
      id: 'doc_2026_29',
      deptId: 'NV.IV',
      book: 'van_ban_di',
      symbol: '55/NV.IV',
      issueDate: '2026-10-27',
      deadline: '2026-10-31',
      summary: 'V/v tổng hợp kết quả thu hồi tiền, tài sản sau thanh tra tính đến hết tháng 10/2026',
      recipient: 'Phòng Nghiệp vụ III; Văn phòng',
      drafterRaw: 'Duy',
      urgency: 'Thường',
      status: 'Đã xử lý',
      note: ''
    },

    // THÁNG 11/2026
    {
      id: 'doc_2026_30',
      deptId: 'NV.IV',
      book: 'tham_muu',
      symbol: '412/QĐ-TTr',
      issueDate: '2026-11-05',
      deadline: '2026-12-18',
      summary: 'Quyết định thanh tra chuyên đề công tác quản lý đất đai và cấp giấy chứng nhận QSDĐ tại UBND huyện Bảo Lạc',
      recipient: 'UBND huyện Bảo Lạc; Đoàn thanh tra số 04',
      drafterRaw: 'Tuấn Anh',
      urgency: 'Khẩn',
      status: 'Đang xử lý',
      note: 'Đoàn đang tổng hợp báo cáo kết quả thanh tra trực tiếp'
    },
    {
      id: 'doc_2026_31',
      deptId: 'NV.IV',
      book: 'tham_muu',
      symbol: '428/TTr-NV.IV',
      issueDate: '2026-11-19',
      deadline: '2026-12-05', // QUÁ HẠN (so với 10/12/2026)
      summary: 'V/v đôn đốc báo cáo kết quả khắc phục tồn tại theo Kết luận thanh tra số 312/KL-TTr tại huyện Trùng Khánh',
      recipient: 'UBND huyện Trùng Khánh',
      drafterRaw: 'Hiếu',
      urgency: 'Khẩn',
      status: 'Đang xử lý',
      note: 'Còn 02 đơn vị trường học chưa nộp biên lai thu hồi ngân sách'
    },
    {
      id: 'doc_2026_32',
      deptId: 'NV.IV',
      book: 'van_ban_di',
      symbol: '61/BC-NV.IV',
      issueDate: '2026-11-26',
      deadline: '2026-12-08', // QUÁ HẠN (so với 10/12/2026)
      summary: 'Báo cáo thẩm định dự thảo Kế hoạch xác minh tài sản, thu nhập năm 2027 thuộc phạm vi Phòng Nghiệp vụ IV',
      recipient: 'Lãnh đạo Thanh tra tỉnh',
      drafterRaw: 'My',
      urgency: 'Thường',
      status: 'Đang xử lý',
      note: 'Đang bổ sung phụ lục danh sách cơ quan bốc thăm ngẫu nhiên'
    },

    // THÁNG 12/2026 (Hiện tại 10/12/2026)
    {
      id: 'doc_2026_33',
      deptId: 'NV.IV',
      book: 'tham_muu',
      symbol: '451/TTr-NV.IV',
      issueDate: '2026-12-01',
      deadline: '2026-12-07', // QUÁ HẠN (so với 10/12/2026)
      summary: 'V/v giải trình bổ sung hồ sơ chuyển mục đích sử dụng đất giai đoạn 2023-2025 phục vụ Đoàn thanh tra tại huyện Bảo Lạc',
      recipient: 'Phòng Tài nguyên và Môi trường huyện Bảo Lạc',
      drafterRaw: 'Duy',
      urgency: 'Thượng khẩn',
      status: 'Chưa xử lý',
      note: 'Cần đôn đốc gấp trước khi chốt biên bản tổng hợp'
    },
    {
      id: 'doc_2026_34',
      deptId: 'NV.IV',
      book: 'tham_muu',
      symbol: '460/BC-TTr',
      issueDate: '2026-12-03',
      deadline: '2026-12-15',
      summary: 'Báo cáo tổng kết công tác thanh tra, giải quyết KNTC và phòng, chống tham nhũng năm 2026; phương hướng nhiệm vụ năm 2027',
      recipient: 'UBND tỉnh Cao Bằng; Thanh tra Chính phủ',
      drafterRaw: 'Thủy',
      urgency: 'Khẩn',
      status: 'Đang xử lý',
      note: 'Đã tổng hợp xong số liệu 11 tháng, chờ chốt số liệu 15/12'
    },
    {
      id: 'doc_2026_35',
      deptId: 'NV.IV',
      book: 'van_ban_di',
      symbol: '65/TB-NV.IV',
      issueDate: '2026-12-05',
      deadline: '2026-12-12',
      summary: 'Thông báo lịch họp kiểm điểm, đánh giá xếp loại chất lượng công chức Phòng Nghiệp vụ IV năm 2026',
      recipient: 'Toàn thể công chức Phòng Nghiệp vụ IV',
      drafterRaw: 'Hường',
      urgency: 'Thường',
      status: 'Đang xử lý',
      note: 'Các đồng chí nộp bản tự kiểm điểm trước 11/12/2026'
    },
    {
      id: 'doc_2026_36',
      deptId: 'NV.IV',
      book: 'tham_muu',
      symbol: '468/KL-TTr',
      issueDate: '2026-12-08',
      deadline: '2026-12-22',
      summary: 'Dự thảo Kết luận thanh tra chuyên đề công tác quản lý đất đai và cấp giấy chứng nhận QSDĐ tại UBND huyện Bảo Lạc',
      recipient: 'Chánh Thanh tra tỉnh (trình thẩm định)',
      drafterRaw: 'Lượng',
      urgency: 'Khẩn',
      status: 'Chưa xử lý',
      note: 'Chờ biên bản làm việc cuối cùng của Tổ xác minh số 2'
    },
    {
      id: 'doc_2026_37',
      deptId: 'NV.IV',
      book: 'van_ban_di',
      symbol: '68/NV.IV',
      issueDate: '2026-12-09',
      deadline: '2026-12-16',
      summary: 'V/v đăng ký danh mục hồ sơ lưu trữ điện tử và nộp lưu hồ sơ các cuộc thanh tra kết thúc trong năm 2026',
      recipient: 'Văn phòng Thanh tra tỉnh',
      drafterRaw: 'Hường',
      urgency: 'Thường',
      status: 'Chưa xử lý',
      note: ''
    },
    {
      id: 'doc_2026_38',
      deptId: 'NV.IV',
      book: 'tham_muu',
      symbol: '472/TTr-NV.IV',
      issueDate: '2026-12-10',
      deadline: '2026-12-19',
      summary: 'V/v tham mưu ý kiến xử lý đơn kiến nghị phản ánh của công dân thị trấn Pác Miầu, huyện Bảo Lâm',
      recipient: 'Lãnh đạo Thanh tra tỉnh',
      drafterRaw: 'Hùng',
      urgency: 'Khẩn',
      status: 'Chưa xử lý',
      note: 'Mới tiếp nhận sáng 10/12/2026'
    },

    // --- VĂN BẢN MẪU CỦA PHÒNG NGHIỆP VỤ I & VĂN PHÒNG (ĐỂ ADMIN XEM TOÀN CƠ QUAN) ---
    {
      id: 'doc_nv1_01',
      deptId: 'NV.I',
      book: 'tham_muu',
      symbol: '445/KL-TTr',
      issueDate: '2026-11-28',
      deadline: '2026-12-12',
      summary: 'Kết luận thanh tra việc chấp hành quy định pháp luật trong đầu tư xây dựng các công trình hạ tầng đô thị TP. Cao Bằng',
      recipient: 'UBND tỉnh; UBND TP. Cao Bằng',
      drafterRaw: 'Khánh',
      urgency: 'Khẩn',
      status: 'Đang xử lý',
      note: 'Đang rà soát phụ lục số liệu quyết toán'
    },
    {
      id: 'doc_nv1_02',
      deptId: 'NV.I',
      book: 'tham_muu',
      symbol: '458/TTr-NV.I',
      issueDate: '2026-12-04',
      deadline: '2026-12-14',
      summary: 'V/v phối hợp cung cấp thông tin quy hoạch sử dụng đất phục vụ thanh tra tại huyện Thạch An',
      recipient: 'Sở Tài nguyên và Môi trường',
      drafterRaw: 'Linh',
      urgency: 'Thường',
      status: 'Chưa xử lý',
      note: ''
    },
    {
      id: 'doc_vp_01',
      deptId: 'VP',
      book: 'tham_muu',
      symbol: '466/TB-TTr',
      issueDate: '2026-12-08',
      deadline: '2026-12-11',
      summary: 'Thông báo lịch giao ban Lãnh đạo Thanh tra tỉnh và Trưởng các phòng chuyên môn tháng 12/2026',
      recipient: 'Lãnh đạo Thanh tra tỉnh; Các Phòng NV.I, II, III, IV, VP',
      drafterRaw: 'Ngọc',
      urgency: 'Khẩn',
      status: 'Đã xử lý',
      note: ''
    }
  ];

  // Chuẩn hóa danh sách văn bản với trường docType được phân loại tự động
  const INITIAL_DOCUMENTS = rawDocs.map(function (d) {
    return Object.assign({}, d, {
      docType: classifyDocBySymbol(d.symbol)
    });
  });

  // Dữ liệu Lịch nghỉ phép tháng 12/2026 (tham chiếu ngày hiện tại 10/12/2026)
  const INITIAL_LEAVES = [
    {
      id: 'lv_01',
      deptId: 'NV.IV',
      userId: 'u_my',
      leaveType: 'annual',
      startDate: '2026-12-09',
      endDate: '2026-12-11',
      days: 3,
      reason: 'Nghỉ phép năm giải quyết việc gia đình tại Hà Nội (đã bàn giao hồ sơ cho Đ/c Thủy)',
      status: 'Đã duyệt',
      approvedBy: 'Đ/c Nguyễn Tuấn Anh',
      createdAt: '2026-12-06 09:15'
    },
    {
      id: 'lv_02',
      deptId: 'NV.IV',
      userId: 'u_hieu',
      leaveType: 'trip',
      startDate: '2026-12-10',
      endDate: '2026-12-11',
      days: 2,
      reason: 'Đi công tác làm việc trực tiếp thu thập biên lai khắc phục sau thanh tra tại huyện Trùng Khánh',
      status: 'Đã duyệt',
      approvedBy: 'Đ/c Nguyễn Tuấn Anh',
      createdAt: '2026-12-08 15:40'
    },
    {
      id: 'lv_03',
      deptId: 'NV.IV',
      userId: 'u_thuy',
      leaveType: 'annual',
      startDate: '2026-12-03',
      endDate: '2026-12-04',
      days: 2,
      reason: 'Nghỉ phép năm đưa người thân khám sức khỏe định kỳ',
      status: 'Đã duyệt',
      approvedBy: 'Đ/c Nguyễn Tuấn Anh',
      createdAt: '2026-12-01 08:30'
    },
    {
      id: 'lv_04',
      deptId: 'NV.IV',
      userId: 'u_huong',
      leaveType: 'annual',
      startDate: '2026-12-17',
      endDate: '2026-12-18',
      days: 2,
      reason: 'Xin nghỉ phép năm về quê dự lễ cưới em ruột',
      status: 'Chờ duyệt',
      approvedBy: '',
      createdAt: '2026-12-09 16:20'
    },
    {
      id: 'lv_05',
      deptId: 'NV.IV',
      userId: 'u_duy',
      leaveType: 'personal',
      startDate: '2026-12-22',
      endDate: '2026-12-22',
      days: 1,
      reason: 'Xin nghỉ việc riêng hoàn tất thủ tục giấy tờ nhà đất gia đình',
      status: 'Chờ duyệt',
      approvedBy: '',
      createdAt: '2026-12-10 08:05'
    },
    {
      id: 'lv_06',
      deptId: 'NV.IV',
      userId: 'u_luong',
      leaveType: 'annual',
      startDate: '2026-12-24',
      endDate: '2026-12-25',
      days: 2,
      reason: 'Đăng ký sử dụng quỹ phép năm cuối năm sau khi hoàn thành dự thảo Kết luận thanh tra',
      status: 'Đã duyệt',
      approvedBy: 'Đ/c La Văn Hùng',
      createdAt: '2026-12-07 10:10'
    },
    {
      id: 'lv_07',
      deptId: 'NV.I',
      userId: 'u_nv1_staff',
      leaveType: 'annual',
      startDate: '2026-12-10',
      endDate: '2026-12-10',
      days: 1,
      reason: 'Nghỉ phép năm chăm con ốm',
      status: 'Đã duyệt',
      approvedBy: 'Đ/c Đặng Quốc Khánh',
      createdAt: '2026-12-09 19:00'
    }
  ];

  // Dữ liệu Chat trao đổi công việc khép kín theo từng Phòng
  const INITIAL_MESSAGES = [
    {
      id: 'msg_01',
      deptId: 'NV.IV',
      senderId: 'u_tuananh',
      senderName: 'Đ/c Nguyễn Tuấn Anh',
      senderTitle: 'Trưởng phòng',
      text: 'Đề nghị các đồng chí tập trung rà soát các đầu việc tồn đọng tuần thứ 2 tháng 12. Đặc biệt lưu ý các văn bản đôn đốc sau thanh tra đã đến hạn.',
      docRef: null,
      createdAt: '2026-12-09 08:30',
      ts: 1796779800000
    },
    {
      id: 'msg_02',
      deptId: 'NV.IV',
      senderId: 'u_my',
      senderName: 'Đ/c Bế Trà My',
      senderTitle: 'Thanh tra viên',
      text: 'Báo cáo Trưởng phòng, em đã cập nhật xong dự thảo danh mục bốc thăm xác minh tài sản thu nhập. Trong 3 ngày em nghỉ phép (09-11/12), file mềm em đã gửi Đ/c Thủy hỗ trợ theo dõi giúp ạ.',
      docRef: {
        id: 'doc_2026_32',
        symbol: '61/BC-NV.IV',
        docType: 'Báo cáo',
        summary: 'Báo cáo thẩm định dự thảo Kế hoạch xác minh tài sản, thu nhập năm 2027 thuộc phạm vi Phòng Nghiệp vụ IV',
        status: 'Đang xử lý'
      },
      createdAt: '2026-12-09 09:05',
      ts: 1796781900000
    },
    {
      id: 'msg_03',
      deptId: 'NV.IV',
      senderId: 'u_hung',
      senderName: 'Đ/c La Văn Hùng',
      senderTitle: 'Phó trưởng phòng',
      text: 'Đ/c Duy khẩn trương liên hệ Phòng TN&MT huyện Bảo Lạc đôn đốc văn bản này nhé, đã quá hạn 3 ngày để kịp ghép số liệu vào dự thảo Kết luận 468/KL-TTr của Đ/c Lượng.',
      docRef: {
        id: 'doc_2026_33',
        symbol: '451/TTr-NV.IV',
        docType: 'Công văn',
        summary: 'V/v giải trình bổ sung hồ sơ chuyển mục đích sử dụng đất giai đoạn 2023-2025 phục vụ Đoàn thanh tra tại huyện Bảo Lạc',
        status: 'Chưa xử lý'
      },
      createdAt: '2026-12-10 08:15',
      ts: 1796865300000
    },
    {
      id: 'msg_04',
      deptId: 'NV.IV',
      senderId: 'u_duy',
      senderName: 'Đ/c Trần Quốc Duy',
      senderTitle: 'Thanh tra viên',
      text: 'Vâng anh Hùng, sáng nay Trưởng phòng TN&MT Bảo Lạc báo đã ký bản scan gửi qua trục liên thông, chiều nay nhận bản chính em sẽ cập nhật sang Đang xử lý ngay ạ!',
      docRef: null,
      createdAt: '2026-12-10 08:28',
      ts: 1796866080000
    },
    {
      id: 'msg_05',
      deptId: 'NV.I',
      senderId: 'u_nv1_head',
      senderName: 'Đ/c Đặng Quốc Khánh',
      senderTitle: 'Trưởng phòng',
      text: 'Phòng Nghiệp vụ I chuẩn bị hồ sơ trình ký Kết luận thanh tra TP. Cao Bằng trước thứ Sáu tuần này nhé.',
      docRef: {
        id: 'doc_nv1_01',
        symbol: '445/KL-TTr',
        docType: 'Kết luận',
        summary: 'Kết luận thanh tra việc chấp hành quy định pháp luật trong đầu tư xây dựng các công trình hạ tầng đô thị TP. Cao Bằng',
        status: 'Đang xử lý'
      },
      createdAt: '2026-12-10 08:00',
      ts: 1796864400000
    }
  ];

  // Danh sách Công việc của phòng năm 2026 (Phục vụ giao việc, theo dõi tiến độ & xuất Excel)
  const INITIAL_TASKS = [
    {
      id: 'tsk_2026_01',
      deptId: 'NV.IV',
      code: '468/KL-TTr',
      title: 'Tổng hợp báo cáo kết quả thanh tra và hoàn thiện dự thảo Kết luận thanh tra quản lý đất đai tại UBND huyện Bảo Lạc',
      category: 'Đoàn thanh tra',
      assigneeRaw: 'Lượng',
      coordinators: 'Đ/c Trần Quốc Duy, Đ/c Đàm Minh Hiếu',
      startDate: '2026-12-02',
      deadline: '2026-12-22',
      priority: 'Khẩn',
      progress: 45,
      status: 'Đang xử lý',
      resultNote: 'Đã xong phần kết quả kiểm tra 04 xã, chờ số liệu giải trình chuyển mục đích SDĐ'
    },
    {
      id: 'tsk_2026_02',
      deptId: 'NV.IV',
      code: '451/TTr-NV.IV',
      title: 'Đôn đốc Phòng TN&MT huyện Bảo Lạc giải trình bổ sung hồ sơ chuyển mục đích sử dụng đất giai đoạn 2023-2025',
      category: 'Đoàn thanh tra',
      assigneeRaw: 'Duy',
      coordinators: 'Đ/c Nông Văn Lượng',
      startDate: '2026-12-01',
      deadline: '2026-12-07',
      priority: 'Thượng khẩn',
      progress: 30,
      status: 'Chưa xử lý',
      resultNote: 'Đơn vị đã gửi bản scan, đang chờ bản dấu đỏ để thẩm tra đối chiếu'
    },
    {
      id: 'tsk_2026_03',
      deptId: 'NV.IV',
      code: '460/BC-TTr',
      title: 'Xây dựng Báo cáo tổng kết công tác thanh tra, giải quyết KNTC và PCTN năm 2026; phương hướng nhiệm vụ năm 2027',
      category: 'Tham mưu văn bản',
      assigneeRaw: 'Thủy',
      coordinators: 'Đ/c Lý Thu Hường',
      startDate: '2026-12-03',
      deadline: '2026-12-15',
      priority: 'Khẩn',
      progress: 75,
      status: 'Đang xử lý',
      resultNote: 'Đã ghép biểu số liệu 11 tháng, chờ chốt phụ lục thu hồi sau thanh tra'
    },
    {
      id: 'tsk_2026_04',
      deptId: 'NV.IV',
      code: '428/TTr-NV.IV',
      title: 'Kiểm tra, thu thập chứng từ nộp thu hồi ngân sách sau Kết luận thanh tra số 312/KL-TTr tại huyện Trùng Khánh',
      category: 'Theo dõi sau thanh tra',
      assigneeRaw: 'Hiếu',
      coordinators: '',
      startDate: '2026-11-19',
      deadline: '2026-12-05',
      priority: 'Khẩn',
      progress: 80,
      status: 'Đang xử lý',
      resultNote: 'Đang công tác trực tiếp tại Trùng Khánh làm việc với 02 trường còn thiếu biên lai'
    },
    {
      id: 'tsk_2026_05',
      deptId: 'NV.IV',
      code: '61/BC-NV.IV',
      title: 'Rà soát, lập danh mục cơ quan, đơn vị dự kiến xác minh tài sản, thu nhập năm 2027 thuộc địa bàn Phòng NV.IV',
      category: 'Phòng, chống tham nhũng',
      assigneeRaw: 'My',
      coordinators: 'Đ/c Hoàng Thị Thủy',
      startDate: '2026-11-26',
      deadline: '2026-12-08',
      priority: 'Thường',
      progress: 70,
      status: 'Đang xử lý',
      resultNote: 'Đ/c Thủy tiếp nhận hồ sơ theo dõi hỗ trợ trong thời gian Đ/c My nghỉ phép'
    },
    {
      id: 'tsk_2026_06',
      deptId: 'NV.IV',
      code: '65/TB-NV.IV',
      title: 'Tổng hợp bản tự kiểm điểm và chuẩn bị hồ sơ họp đánh giá, xếp loại chất lượng công chức Phòng NV.IV năm 2026',
      category: 'Tổng hợp - Nội vụ phòng',
      assigneeRaw: 'Hường',
      coordinators: 'Toàn thể công chức phòng',
      startDate: '2026-12-05',
      deadline: '2026-12-12',
      priority: 'Thường',
      progress: 60,
      status: 'Đang xử lý',
      resultNote: 'Đã thu 6/8 bản kiểm điểm cá nhân'
    },
    {
      id: 'tsk_2026_07',
      deptId: 'NV.IV',
      code: '472/TTr-NV.IV',
      title: 'Nghiên cứu hồ sơ, tham mưu phiếu đề xuất xử lý đơn kiến nghị phản ánh của công dân thị trấn Pác Miầu, huyện Bảo Lâm',
      category: 'Giải quyết KNTC',
      assigneeRaw: 'Hùng',
      coordinators: 'Đ/c Trần Quốc Duy',
      startDate: '2026-12-10',
      deadline: '2026-12-19',
      priority: 'Khẩn',
      progress: 15,
      status: 'Chưa xử lý',
      resultNote: 'Mới tiếp nhận hồ sơ từ Văn phòng chuyển sang sáng 10/12/2026'
    },
    {
      id: 'tsk_2026_08',
      deptId: 'NV.IV',
      code: '68/NV.IV',
      title: 'Chỉnh lý, số hóa và bàn giao nộp lưu hồ sơ các cuộc thanh tra kết thúc trong năm 2026 về Lưu trữ cơ quan',
      category: 'Tổng hợp - Nội vụ phòng',
      assigneeRaw: 'Hường',
      coordinators: 'Các Trưởng đoàn thanh tra',
      startDate: '2026-12-09',
      deadline: '2026-12-20',
      priority: 'Thường',
      progress: 20,
      status: 'Chưa xử lý',
      resultNote: 'Đã lập xong mục lục hồ sơ 02 cuộc thanh tra Quý II và Quý III'
    },
    {
      id: 'tsk_2026_09',
      deptId: 'NV.IV',
      code: '365/KH-TTr',
      title: 'Rà soát chồng chéo và hoàn tất đề xuất danh mục Kế hoạch thanh tra năm 2027 trình Chánh Thanh tra tỉnh',
      category: 'Tham mưu văn bản',
      assigneeRaw: 'Tuấn Anh',
      coordinators: 'Đ/c La Văn Hùng, Đ/c Nông Văn Lượng',
      startDate: '2026-10-10',
      deadline: '2026-11-25',
      priority: 'Khẩn',
      progress: 100,
      status: 'Đã xử lý',
      resultNote: 'Đã hoàn thành đối chiếu với Kiểm toán Nhà nước và Thanh tra các sở'
    },
    // Công việc mẫu các phòng khác
    {
      id: 'tsk_nv1_01',
      deptId: 'NV.I',
      code: '445/KL-TTr',
      title: 'Hoàn thiện phụ lục quyết toán dự thảo Kết luận thanh tra đầu tư xây dựng hạ tầng đô thị TP. Cao Bằng',
      category: 'Đoàn thanh tra',
      assigneeRaw: 'Khánh',
      coordinators: 'Đ/c Triệu Mai Linh',
      startDate: '2026-11-28',
      deadline: '2026-12-14',
      priority: 'Khẩn',
      progress: 85,
      status: 'Đang xử lý',
      resultNote: 'Đang rà soát lần cuối trước khi trình ký'
    },
    {
      id: 'tsk_vp_01',
      deptId: 'VP',
      code: '466/TB-TTr',
      title: 'Chuẩn bị tài liệu phục vụ Hội nghị tổng kết công tác ngành Thanh tra tỉnh Cao Bằng năm 2026',
      category: 'Tổng hợp - Nội vụ phòng',
      assigneeRaw: 'Ngọc',
      coordinators: 'Các Phòng Nghiệp vụ I, II, III, IV',
      startDate: '2026-12-05',
      deadline: '2026-12-23',
      priority: 'Khẩn',
      progress: 50,
      status: 'Đang xử lý',
      resultNote: 'Đang tổng hợp báo cáo thành phần của các phòng'
    }
  ];

  window.TTCB_SEED = {
    CHUC_DANH_PHONG: CHUC_DANH_PHONG,
    LOAI_NGHI_PHEP: LOAI_NGHI_PHEP,
    LOAI_CONG_VIEC: LOAI_CONG_VIEC,
    classifyDocBySymbol: classifyDocBySymbol,
    INITIAL_DEPARTMENTS: INITIAL_DEPARTMENTS,
    INITIAL_USERS: INITIAL_USERS,
    INITIAL_DOCUMENTS: INITIAL_DOCUMENTS,
    INITIAL_TASKS: INITIAL_TASKS,
    INITIAL_LEAVES: INITIAL_LEAVES,
    INITIAL_MESSAGES: INITIAL_MESSAGES
  };
})(window);
