// Build-only check without Foundry:  npm install solc@0.8.30 && node compile.cjs
const solc = require('solc'), fs = require('fs'), path = require('path');
const srcDir = 'src', sources = {};
for (const f of fs.readdirSync(srcDir)) sources[f] = { content: fs.readFileSync(path.join(srcDir,f),'utf8') };
const input = { language:'Solidity', sources, settings:{ optimizer:{enabled:true,runs:200}, outputSelection:{'*':{'*':['abi','evm.bytecode.object']}} } };
const imp = p => fs.existsSync(path.join(srcDir,p)) ? {contents: fs.readFileSync(path.join(srcDir,p),'utf8')} : {error:'not found'};
const out = JSON.parse(solc.compile(JSON.stringify(input), { import: imp }));
const errs = (out.errors||[]).filter(e=>e.severity==='error');
console.log('solc', solc.version(), '| errors:', errs.length);
errs.forEach(e=>console.log(e.formattedMessage));
process.exit(errs.length?1:0);
