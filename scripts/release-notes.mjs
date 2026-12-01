/**
 * Release notes and checksum text for H-PDF, kept free of file system, git and
 * network access so they can be unit-tested (src/tests/release-notes.test.ts).
 *
 * Every release carries both editions: the Full installer with all engines
 * bundled, and the Lite installer built from the `lite` branch.
 */

const DOWNLOAD_BASE = (repo, tag) =>
  `https://github.com/${repo}/releases/download/${tag}`;

/**
 * One line per file: `<sha256>  <name>`, the format `sha256sum -c` reads.
 * `checksums` is [{ sha256, name }].
 */
export function buildChecksums(checksums) {
  if (!Array.isArray(checksums) || checksums.length === 0) {
    throw new Error('No files to checksum.');
  }
  return (
    checksums
      .map(({ sha256, name }) => {
        if (!/^[0-9a-f]{64}$/.test(sha256) || !name) {
          throw new Error(`Invalid checksum entry for ${name ?? '?'}.`);
        }
        return `${sha256}  ${name}`;
      })
      .join('\n') + '\n'
  );
}

function downloadList(repo, tag, names) {
  const base = DOWNLOAD_BASE(repo, tag);
  return names
    .map((name) => `- [${name}](${base}/${name})`)
    .join('\n');
}

/**
 * The release body. `editions` is [{ productName, label, files, source }]
 * where `files` are the installer file names and `source` the source archive
 * name. `checksums` is the text from buildChecksums().
 */
export function buildReleaseNotes({ version, tag, repo, editions, checksums }) {
  if (!Array.isArray(editions) || editions.length === 0) {
    throw new Error('A release needs at least one edition.');
  }
  const hasLite = editions.some((edition) => /lite/i.test(edition.productName));

  const downloadSections = editions
    .map(({ label, files, source }) => {
      const names = source ? [...files, source] : [...files];
      return `### ${label}\n\n${downloadList(repo, tag, names)}`;
    })
    .join('\n\n');

  const hashLines = checksums
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [hash, name] = line.split(/\s{2}/);
      return `\`${name}\`: \`${hash}\``;
    })
    .join('\n');

  return `# H-PDF ${version}

Bộ công cụ PDF tiếng Việt chạy hoàn toàn trên máy: đọc, sửa, chuyển đổi, nén, ký và bảo vệ tài liệu. Tệp không rời khỏi máy.

## Tải về

${downloadSections}

## Kiểm tra tệp

SHA-256 của từng tệp:

${hashLines}

## Cài đặt

- **Windows 10/11 64-bit:** chạy tệp \`Setup.exe\` của bản bạn chọn (cài cho tài khoản hiện tại, không cần quyền Administrator, có nút *Cập nhật và khởi động lại* trong ứng dụng).
- **Bản Portable:** chạy trực tiếp \`Portable.exe\`, không cần cài; bản này mở trang tải khi có bản mới.${
    hasLite
      ? '\n- **Bản Lite:** bản gọn, không kèm bộ xử lý nặng; dùng cùng một số phiên bản với bản đầy đủ.'
      : ''
  }
- Bộ cài chưa có chữ ký số: Windows SmartScreen có thể hỏi, bấm **More info › Run anyway**.

Nút **Kiểm tra cập nhật** trong ứng dụng đọc \`${tag}\` của release mới nhất trên GitHub; vì vậy đừng đánh dấu release này là bản cũ.

Giấy phép: AGPL-3.0. Dựa trên BentoPDF (© BentoPDF Contributors).
`;
}
