// Builds the PDF User Guide from public/user-guide.html (runs under Electron):
//   npx electron scripts/make-guide.cjs [folder of new .png screenshots]
// Screenshots, when given, are shrunk to JPEG into public/guide first.
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, nativeImage } = require('electron');

const root = path.join(__dirname, '..');
const shots = process.argv.slice(2).find((a) => fs.existsSync(a) && fs.statSync(a).isDirectory());

app.whenReady().then(async () => {
  try {
    if (shots) {
      const out = path.join(root, 'public', 'guide');
      fs.mkdirSync(out, { recursive: true });
      for (const f of fs.readdirSync(shots).filter((n) => n.endsWith('.png'))) {
        const img = nativeImage.createFromPath(path.join(shots, f));
        const small = img.getSize().width > 1400 ? img.resize({ width: 1400, quality: 'best' }) : img;
        fs.writeFileSync(path.join(out, f.replace(/\.png$/, '.jpg')), small.toJPEG(82));
      }
    }
    const win = new BrowserWindow({ show: false, width: 900, height: 1200 });
    await win.loadFile(path.join(root, 'public', 'user-guide.html'));
    await win.webContents.executeJavaScript('Promise.all([...document.images].map((i) => i.complete || new Promise((r) => (i.onload = i.onerror = r))))');
    const pdf = await win.webContents.printToPDF({
      pageSize: 'A4',
      printBackground: true,
      margins: { top: 0.6, bottom: 0.6, left: 0.7, right: 0.7 },
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: '<div style="width:100%;font:9px Georgia,serif;color:#8a7a68;text-align:center">AI Story Telling · User Guide · <span class="pageNumber"></span></div>',
    });
    fs.writeFileSync(path.join(root, 'public', 'user-guide.pdf'), pdf);
    console.log(`User Guide PDF: ${(pdf.length / 1024).toFixed(0)} KB`);
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  }
  app.quit();
});
