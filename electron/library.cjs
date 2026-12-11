// A "library" is the folder where everything is stored:
//   library.db        SQLite database with all story data
//   images/ab/<sha>.ext  original image files (content-addressed, de-duplicated)
//   thumbs/<sha>.jpg  generated thumbnails
//   backups/          rolling copies of library.db taken at startup
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Database } = require('./database.cjs');

const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'];
const THUMB_WIDTH = 480;
const MAX_BACKUPS = 10;
const LIBRARY_ITEMS = ['library.db', 'images', 'thumbs', 'backups'];

function defaultImageTools() {
  // Loaded lazily so this module can be used from plain Node in tests.
  const { nativeImage } = require('electron');
  return {
    makeThumbnail(buffer, ext) {
      const img = nativeImage.createFromBuffer(buffer);
      if (img.isEmpty()) return null; // format nativeImage can't decode (webp/gif)
      const size = img.getSize();
      const scaled = size.width > THUMB_WIDTH ? img.resize({ width: THUMB_WIDTH, quality: 'good' }) : img;
      const asJpeg = ext === '.jpg' || ext === '.jpeg';
      return {
        width: size.width,
        height: size.height,
        data: asJpeg ? scaled.toJPEG(82) : scaled.toPNG(),
        ext: asJpeg ? '.jpg' : '.png',
      };
    },
    // Pictures for AI models: at most 1280px on the long side, as JPEG.
    shrinkForAi(buffer) {
      const img = nativeImage.createFromBuffer(buffer);
      if (img.isEmpty()) return null;
      const { width, height } = img.getSize();
      const scale = Math.min(1, 1280 / Math.max(width, height));
      const out = scale < 1 ? img.resize({ width: Math.round(width * scale), height: Math.round(height * scale), quality: 'good' }) : img;
      return { data: out.toJPEG(85).toString('base64'), mediaType: 'image/jpeg' };
    },
  };
}

const MEDIA_TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp' };

function processAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

class Library {
  static async open(root, imageTools) {
    const lib = new Library();
    lib.root = path.resolve(root);
    lib.imageTools = imageTools || null;
    for (const dir of ['images', 'thumbs', 'backups']) {
      fs.mkdirSync(path.join(lib.root, dir), { recursive: true });
    }
    lib.lock();
    lib.backupDatabase();
    lib.db = await Database.open(path.join(lib.root, 'library.db'));
    return lib;
  }

  // Only one program may have a library open: the database lives in memory and
  // is written back whole, so two at once would overwrite each other's changes.
  lock() {
    const file = path.join(this.root, 'library.lock');
    const other = Number.parseInt(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '', 10);
    if (other && other !== process.pid && processAlive(other)) {
      throw new Error('This library is already open in another Quillkeep window or web server. Close that first.');
    }
    fs.writeFileSync(file, String(process.pid));
    this.lockFile = file;
  }

  unlock() {
    try {
      if (this.lockFile && fs.readFileSync(this.lockFile, 'utf8') === String(process.pid)) fs.rmSync(this.lockFile, { force: true });
    } catch {
      // already gone
    }
    this.lockFile = null;
  }

  static isLibrary(dir) {
    return fs.existsSync(path.join(dir, 'library.db'));
  }

  tools() {
    if (!this.imageTools) this.imageTools = defaultImageTools();
    return this.imageTools;
  }

  // A picture for an AI model: shrunk when the image tools can, otherwise the
  // original (or its thumbnail when the original is too big to send).
  imageForAi(fileRel, thumbRel) {
    const buffer = fs.readFileSync(this.abs(fileRel));
    const shrunk = this.tools().shrinkForAi?.(buffer);
    if (shrunk) return shrunk;
    const rel = buffer.length > 3.5 * 1048576 && thumbRel ? thumbRel : fileRel;
    const mediaType = MEDIA_TYPES[path.extname(rel).toLowerCase()];
    if (!mediaType) throw new Error(`The AI can't read this kind of picture (${path.extname(rel)})`);
    const data = rel === fileRel ? buffer : fs.readFileSync(this.abs(rel));
    if (data.length > 3.5 * 1048576) throw new Error('This picture is too large to send to the AI.');
    return { data: data.toString('base64'), mediaType };
  }

  // Resolve a library-relative path, refusing anything outside the library.
  abs(rel) {
    const full = path.resolve(this.root, rel);
    const rootWithSep = this.root.endsWith(path.sep) ? this.root : this.root + path.sep;
    if (!full.startsWith(rootWithSep)) throw new Error('Path is outside the library');
    return full;
  }

  backupDatabase() {
    const dbFile = path.join(this.root, 'library.db');
    if (!fs.existsSync(dbFile)) return;
    const dir = path.join(this.root, 'backups');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    fs.copyFileSync(dbFile, path.join(dir, `library-${stamp}.db`));
    const old = fs
      .readdirSync(dir)
      .filter((f) => f.startsWith('library-') && f.endsWith('.db'))
      .sort()
      .reverse()
      .slice(MAX_BACKUPS);
    for (const f of old) fs.rmSync(path.join(dir, f), { force: true });
  }

  // Copies an image into the library (once per unique content) and builds a
  // thumbnail. Returns the metadata to store in the images table.
  importFile(srcPath) {
    const ext = path.extname(srcPath).toLowerCase();
    if (!IMAGE_EXTENSIONS.includes(ext)) {
      throw new Error(`Unsupported file type "${ext || 'none'}"`);
    }
    const buffer = fs.readFileSync(srcPath);
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const storedExt = ext === '.jpeg' ? '.jpg' : ext;
    const filePath = path.posix.join('images', sha256.slice(0, 2), sha256 + storedExt);
    const fullPath = this.abs(filePath);
    if (!fs.existsSync(fullPath)) {
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, buffer);
    }

    let thumbPath = null;
    let width = null;
    let height = null;
    try {
      const thumb = this.tools().makeThumbnail(buffer, ext);
      if (thumb) {
        width = thumb.width;
        height = thumb.height;
        thumbPath = path.posix.join('thumbs', sha256 + thumb.ext);
        const fullThumb = this.abs(thumbPath);
        if (!fs.existsSync(fullThumb)) fs.writeFileSync(fullThumb, thumb.data);
      }
    } catch {
      thumbPath = null; // thumbnails are optional; the original is shown instead
    }

    return {
      file_path: filePath,
      thumb_path: thumbPath,
      sha256,
      width,
      height,
      file_size: buffer.length,
      original_name: path.basename(srcPath),
    };
  }

  // Delete stored files that no image row references any more.
  removeUnusedFiles(rows) {
    for (const row of rows) {
      // card pictures and story pictures share the same files
      const stillUsed = this.db.get('SELECT 1 AS used FROM images WHERE file_path = ? UNION ALL SELECT 1 FROM story_images WHERE file_path = ? LIMIT 1', [row.file_path, row.file_path]);
      if (stillUsed) continue;
      for (const rel of [row.file_path, row.thumb_path]) {
        if (!rel) continue;
        try {
          fs.rmSync(this.abs(rel), { force: true });
        } catch {
          // ignore: a missing file is already the desired state
        }
      }
    }
  }

  close() {
    if (this.db) this.db.close();
    this.db = null;
    this.unlock();
  }
}

// Copy (and optionally remove) the library's own items to a new folder.
function copyLibrary(fromRoot, toRoot, { removeOld = false } = {}) {
  fs.mkdirSync(toRoot, { recursive: true });
  for (const item of LIBRARY_ITEMS) {
    const src = path.join(fromRoot, item);
    if (fs.existsSync(src)) fs.cpSync(src, path.join(toRoot, item), { recursive: true });
  }
  if (removeOld) {
    for (const item of LIBRARY_ITEMS) {
      fs.rmSync(path.join(fromRoot, item), { recursive: true, force: true });
    }
  }
}

module.exports = { Library, copyLibrary, IMAGE_EXTENSIONS, LIBRARY_ITEMS };
