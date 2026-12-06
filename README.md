# KHƯT 2 · Đăng ký giải ngân – thu nợ T+1

App đăng ký giải ngân / thu nợ T+1, ghi trực tiếp vào Google Sheet đăng ký của chi nhánh.

- `index.html` – giao diện (GitHub Pages). Khi chưa có link Apps Script, app chạy ở chế độ DEMO.
- `apps-script/Code.gs`, `apps-script/Index.html` – dán vào Google Apps Script để ghi thật vào Google Sheet.

## Cài đặt Apps Script (1 lần)
1. Vào script.google.com bằng tài khoản có quyền sửa file đăng ký → Dự án mới.
2. Dán `Code.gs`; thêm file HTML tên `Index`, dán `apps-script/Index.html`.
3. Chạy hàm `testKetNoi` để cấp quyền.
4. Triển khai → Ứng dụng web → Thực thi: Tôi · Truy cập: Bất kỳ ai.
5. Dán link `…/exec` vào ⚙ Cài đặt của app (hoặc dòng `API_URL` trong `index.html`).
