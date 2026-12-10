# Hệ thống quản lý văn bản, nhân sự — Thanh tra tỉnh Cao Bằng

Ứng dụng Web Single Page Application (SPA) tĩnh, thiết kế chuẩn **Mobile-First & Responsive**, tích hợp sẵn dữ liệu năm **2026** của **Phòng Nghiệp vụ IV (NV.IV)** và hỗ trợ đồng bộ đa thiết bị theo thời gian thực qua **Firebase Realtime Database / Cloud Firestore** khi triển khai trên **GitHub Pages**.

## Tính năng nổi bật
1. **Nhận diện thương hiệu ngành Thanh tra Việt Nam:** Header gắn biểu trưng ngành Thanh tra Việt Nam, tự động chuyển đổi giữa **Sidebar + Bảng dữ liệu** trên máy tính (`>= 768px`) và **Card View + Bottom Navigation Bar 5 tab** trên điện thoại (`< 768px`).
2. **Phân quyền 3 cấp & Liên kết "Tên ngắn":**
   - **Admin (Lãnh đạo Thanh tra tỉnh):** Quản lý Phòng/Ban, cấp tài khoản Trưởng phòng, chuyển góc nhìn giám sát từng phòng hoặc toàn cơ quan.
   - **Trưởng phòng & Phó Trưởng phòng được ủy quyền:** Quản lý 5 mức chức danh (`Trưởng phòng`, `Phó trưởng phòng`, `Thanh tra viên chính`, `Thanh tra viên`, `Chuyên viên`), liên kết tên ngắn (*Tuấn Anh, My, Thủy, Hiếu, Duy, Hường, Hùng, Lượng*) thành chuẩn `Đ/c Họ tên – Chức danh`, giao việc và duyệt đơn nghỉ phép.
   - **Cán bộ / Chuyên viên:** Lọc nhanh *"Việc của tôi"*, thêm văn bản tham mưu, cập nhật tiến độ, đăng ký nghỉ phép và chat nội bộ.
3. **Sổ văn bản & Tự động nhận diện thể loại văn bản:**
   - Tách 2 sổ (*Sổ văn bản tham mưu* và *Sổ văn bản đi của phòng*).
   - Tự động phân loại ký hiệu `.../TTr-NV.IV`, `.../NV.IV` là **Công văn** (`TTr` = Thanh tra), và nhận diện chính xác `/BC-`, `/QĐ-`, `/TB-`, `/BB-`, `/CTr-`, `/KH-`, `/GUQ-`, `/KL-`, `/PĐX-`.
   - 5 thẻ KPI lọc nhanh + 3 biểu đồ tương tác Chart.js.
4. **Quản lý Lịch nghỉ phép & Cảnh báo giao việc:**
   - 4 thẻ quân số, bảng Timeline trực quan theo tháng, tự động trừ quỹ phép năm khi duyệt và **cảnh báo tức thời nếu giao văn bản cho cán bộ đang nghỉ phép/công tác**.
5. **Kênh Chat nội bộ khép kín theo Phòng:** Đính kèm trực tiếp thẻ trích dẫn văn bản bằng nút **"Trao đổi"** để đôn đốc tiến độ đúng trọng tâm.

## Triển khai lên GitHub Pages
1. Đẩy toàn bộ mã nguồn thư mục này (`index.html`, `.nojekyll`, `assets/`) lên GitHub Repository.
2. Vào **Settings → Pages → Build and deployment → Source: Deploy from a branch (`main` / `/ (root)`)** → **Save**.
3. Mở trang web trên GitHub Pages, vào mục **Cấu hình Cloud & GitHub** và dán `firebaseConfig` để đồng bộ dữ liệu thời gian thực trên mọi thiết bị.
