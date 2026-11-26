// data.js (window.KARVON_DATA) -> JSON. Ishlatish:
//   node tools/export_data_js.js <data.js yo'li> <chiqish.json>
// data.js sandbox (vm) ichida o'qiladi, tashqi kodga kirish yo'q.
const fs = require('fs'), vm = require('vm');
const [src, out] = process.argv.slice(2);
const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(src, 'utf8'), ctx, { timeout: 2000 });
fs.writeFileSync(out, JSON.stringify(ctx.window.KARVON_DATA, null, 1));
