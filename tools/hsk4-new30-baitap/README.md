# Bài tập HSK 4 3.0 (phiếu KAT, docx có đáp án + giải thích)

Đã nhập live và đọc lại ngày **18/12/2026**: **1.760 câu hỏi + 1.760 đáp án kèm giải thích**,
phủ đủ **2.000/2.000 mục** (100 mục × 20 bài) vào giáo trình `hsk4-new30`
("HSK 4 — Tân giáo trình 3.0"), tag `hsk4-new30-kat-docx`. Chạy lại kế hoạch thêm 0.

Nguồn: Google Drive `TÀI LIỆU GIẢNG DẠY KAT/HSK4/{HSK4 1, HSK4 2} {BÀI TẬP, ĐÁP ÁN}`,
file `Bai_N_Bai_tap.docx` + `Bai_N_Dap_an.docx` (header "NEW HSK 4 – 3.0"). Không dùng
thư mục `BÀI TẬP HSK 4` (PDF ôn tập 50 câu là giáo trình 2.0). Ngữ pháp trọng tâm của
từng phiếu đã đối chiếu khớp bài cùng số trong giáo trình. SHA-256 ở `manifest.json`.

| Mục phiếu | Số mục/bài | Dạng hệ thống | Chấm |
| --- | ---: | --- | --- |
| 1 Sắp xếp câu | 12 | `reorder` (thêm khối dấu câu) | tự động |
| 2 Điền từ (ngân hàng 16 từ chung, mỗi từ 1 lần) | 16 | `fill_blank` + `word_bank` | tự động |
| 3 Viết lại câu theo cấu trúc | 12 | `sentence_correction` + `self_check` | không chấm, hiện câu mẫu |
| 4A Dịch Trung → Việt | 6 | `essay` (target vi) | GV chấm, HV xem bản dịch gợi ý |
| 4B Dịch Việt → Trung | 6 | `translation` + `self_check` | không chấm, hiện câu gợi ý |
| 5 Hội thoại (4 đoạn × 4 ô) | 16 | `fill_blank` (1 câu/đoạn) | tự động từng ô |
| 6 Đặt câu | 10 | `essay` | GV chấm, HV xem câu mẫu |
| 7 Gần/trái nghĩa · phân biệt từ | 8 | `multiple_choice` | tự động |
| 8 Sửa lỗi sai | 10 | `sentence_correction` + `self_check` | không chấm, hiện câu đúng |
| 9 Dịch đoạn | 2 | `essay` + `passage` | GV chấm, HV xem bản dịch mẫu |
| 10 Viết đoạn văn | 2 | `essay` | GV chấm, HV xem bài mẫu + tiêu chí |

Giải thích của file đáp án nằm ở `question_answers.explanation`; học viên thấy sau khi
nộp (màn "Xem lại bài làm"). Giải thích của câu `essay` cần migration
`0080_essay_review_explanation.sql` (trước đó 0052 ẩn đi). `source.numbers` đánh số
1–100 liên tục trong bài; `source.local_numbers` giữ số trong mục của phiếu.
Phần "Ghi chú tự rà soát" cuối phiếu Bài 11–20 ghi rõ không tính vào 100 yêu cầu, không nhập.

Theo yêu cầu người dùng (18/12/2026), viết lại câu / sửa lỗi / dịch Việt → Trung **không
chấm điểm** (`content.self_check = true`, migration `0081_self_check_questions.sql`): không tính
vào điểm, không chờ giáo viên; sau khi nộp hiện bài làm + đáp án tham khảo + giải thích.
560 câu đã nhập được cập nhật tại chỗ bằng `apply_self_check.py` (giữ ID, đáp án, giải thích).
Trình soạn câu hỏi có ô tích "Không chấm điểm" cho câu dịch / sửa câu.

```sh
python3 tools/hsk4-new30-baitap/probe_live.py
python3 tools/hsk4-new30-baitap/digitize.py          # docx → payload + manifest
node tools/hsk4-new30-baitap/validate-payload.cjs
python3 tools/hsk4-new30-baitap/import_live.py          # kế hoạch
python3 tools/hsk4-new30-baitap/import_live.py --apply  # ghi phần thiếu + đọc lại
python3 tools/hsk4-new30-baitap/import_live.py --verify
```
