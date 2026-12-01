# Phát hành H-PDF

Tài liệu này là quy trình phát hành bản chính (`main`). Nhánh `lite` chỉ dùng để
build cục bộ, không có repo/release riêng. Số phiên bản dùng chung cho cả hai
nhánh.

## 1. Một phiên bản, một nguồn

`package.json` ở gốc là **nguồn duy nhất** của số phiên bản. Không sửa tay
`desktop/package.json` hay lockfile: `scripts/version.mjs` ghi số đó vào tất cả
các nơi cần thiết.

| Tệp                         | Được ghi gì                                  |
| --------------------------- | -------------------------------------------- |
| `package.json`              | `version` (nguồn)                            |
| `package-lock.json`         | `version` và `packages[""].version`          |
| `desktop/package.json`      | `version` — electron-builder đọc tệp này     |
| `desktop/package-lock.json` | `version` và `packages[""].version`          |
| `chart/Chart.yaml`          | `appVersion`; `version` của chart tăng riêng |

`chart/Chart.yaml` có hai số khác nhau: `appVersion` luôn bằng phiên bản ứng
dụng, còn `version` là phiên bản của chart Helm và chỉ tăng khi phát hành.

Kiểm tra bất cứ lúc nào:

```bash
npm run version:show          # in số hiện tại
npm run version:check         # lỗi nếu có tệp lệch
```

Đổi số khi cần (không phát hành):

```bash
npm run version:set -- 1.0.1
npm run version:patch         # 1.0.1 → 1.0.2
npm run version:minor         # 1.0.1 → 1.1.0
npm run version:major         # 1.0.1 → 2.0.0
```

## 2. Phát hành một phiên bản

```bash
# 1. Commit mọi thay đổi tính năng/sửa lỗi trước (cây làm việc phải sạch)
git add .
git commit -m "Mô tả thay đổi"

# 2. Một lệnh làm toàn bộ phần còn lại
npm run release          # bản vá
npm run release:minor    # thêm tính năng
npm run release:major    # thay đổi lớn
```

`scripts/release.mjs` làm theo thứ tự:

1. Tăng phiên bản trong tất cả các tệp ở trên và kiểm tra lại.
2. Chạy `npx tsc --noEmit` và `npm run test:run`.
3. Chạy `npm run desktop:dist` để tạo bộ cài **Full** trong `release/` (bước này tải và kiểm tra mã băm mọi bộ xử lý đi kèm trước khi build).
4. Tăng phiên bản, build và commit bộ cài **Lite** từ worktree `.worktrees/lite`.
5. Commit riêng `Release vX.Y.Z` trên `main`.
6. Tạo `H-PDF-<edition>-<version>-Source.zip` cho từng bản và một tệp
   `SHA256SUMS-H-PDF-<version>.txt` chung.
7. Push commit lên nhánh `main` và nhánh `lite` của repo.
8. Tạo GitHub Release; GitHub tạo tag `vX.Y.Z` tại commit trên `main`. Đính kèm
   Setup/Portable của **cả hai bản**, hai Source.zip và SHA256SUMS; đánh dấu là
   bản mới nhất.

**Một release luôn có đủ Full và Lite.** Lite được build tự động từ worktree
`lite` (mặc định `.worktrees/lite`, đổi bằng biến `LITE_DIR`). Cờ `--no-lite`
chỉ dùng khi cần dựng lại bản Full gấp; release tạo bằng cờ đó là release
thiếu bản Lite.

Tag được tạo trên GitHub, không tạo tag local: các worktree dùng chung danh sách
tag, nên hai edition cùng phiên bản sẽ tranh nhau tag `vX.Y.Z`.

Các cờ hữu ích (đặt sau `--`):

```bash
npm run release -- --skip-tests
npm run release -- --skip-build      # phát hành lại bản đã build trong release/ (không tăng phiên bản)
npm run release -- --no-lite         # chỉ bản Full (không khuyến nghị)
npm run release -- --no-push         # chỉ commit ở máy
npm run release -- --no-github       # push nhưng chưa tạo Release
npm run release -- --allow-dirty     # bỏ kiểm tra cây làm việc sạch
```

## 3. Điều kiện để tạo Release

- `gh` đã đăng nhập (`gh auth login`) hoặc đặt biến `GH_TOKEN`.
- Remote trỏ tới repo chính: `https://github.com/MiERP/H-PDF-Full.git`.
- Phải đang ở nhánh `main`; script từ chối push từ nhánh khác (dùng `--no-push` nếu chỉ muốn commit cục bộ).
- Tag của release phải là **release mới nhất**. Nút _Kiểm tra cập nhật_ trong
  ứng dụng đọc `/releases/latest` và so tag đó với phiên bản đang chạy. Tag do
  GitHub tạo khi release được tạo; không cần tạo tag local.
- Worktree Lite tồn tại và đang ở nhánh `lite`, cây làm việc sạch, đã chạy
  `npm install`:

  ```bash
  git worktree add .worktrees/lite lite   # lần đầu
  cd .worktrees/lite && npm install && cd ../..
  ```

  Worktree khác dùng biến `LITE_DIR` (đường dẫn tuyệt đối hoặc tương đối với
  repo).

Sau khi release được tạo, kiểm tra lại rằng release có đủ: Setup và Portable
của **H-PDF-Full** và **H-PDF-Lite**, hai tệp Source.zip, `SHA256SUMS-H-PDF-<version>.txt`.

```bash
# repo chính dùng remote tên origin (mặc định)
npm run release

# nếu remote có tên khác
RELEASE_REMOTE=origin npm run release

# worktree Lite dùng remote khác với main
LITE_REMOTE=lite npm run release

# hoặc chỉ định thẳng repo, không cần remote
RELEASE_REPO=MiERP/H-PDF-Full npm run release
```

## 4. macOS và Linux

`npm run release` chỉ tạo bộ cài Windows tại máy. Sau khi Release đã có, chạy
workflow `.github/workflows/desktop-release.yml` (Actions → Run workflow) với
đúng tag `X.Y.Z`; workflow build từ tag đó và đính kèm DMG/AppImage/deb cùng
`SHA256SUMS` vào release hiện có.

## 5. Ghi chú

- Bộ cài chưa ký số. Windows SmartScreen có thể cảnh báo; macOS cần chuột phải →
  Open ở lần mở đầu. Nút *Cập nhật và khởi động lại* chỉ dùng mã SHA-256 do
  GitHub tính cho tệp đã đăng (`digest` của asset), không đọc hash trong ghi chú
  release; tệp không có digest thì ứng dụng mở trang tải thay vì tự cài.
- Release phải kèm mã nguồn đúng phiên bản (AGPL-3.0). `Source.zip` của từng bản
  và tab _Source code_ của GitHub đáp ứng yêu cầu này.
- Không sửa số phiên bản trực tiếp trong `desktop/package.json`,
  `package-lock.json` hay `chart/Chart.yaml`; `npm run version:check` sẽ báo lệch.
