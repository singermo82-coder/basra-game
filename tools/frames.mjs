/* cardlight proof frames: fresh profile -> card -> type Neno -> closed -> country tap -> reload, at two aspects.
   usage: node frames.mjs <ws-url> <base-url> <label> <w> <h> <outdir>
   Each shot is time-boxed: a hung capture is reported as FAILED, it never stops the run. */
const [,,ws_url,base,label,W,H,outdir]=process.argv;
const fs=await import('node:fs');
const ws=new WebSocket(ws_url);let n=0;const p=new Map();
const send=(m,pr={})=>new Promise(r=>{const i=++n;p.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:pr}))});
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&p.has(m.id)){p.get(m.id)(m);p.delete(m.id)}};
await new Promise(r=>ws.onopen=r);
await send('Page.enable');await send('Runtime.enable');
const ev=async(x)=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true});return r.result?.result?.value};
const shot=async(name)=>{const f=outdir+'/'+label+'-'+name+'.jpg';
  const r=await Promise.race([send('Page.captureScreenshot',{format:'jpeg',quality:82,clip:{x:0,y:0,width:+W,height:+H,scale:1}}),new Promise(x=>setTimeout(()=>x({hung:1}),12000))]);
  if(r.hung||!r.result?.data){console.log('SHOT FAILED '+name);return}
  fs.writeFileSync(f,Buffer.from(r.result.data,'base64'));console.log('SHOT '+f)};
const wait=async(expr,ms)=>{const t=Date.now();while(Date.now()-t<ms){if(await ev(expr))return true;await new Promise(r=>setTimeout(r,250))}return false};
await send('Emulation.setDeviceMetricsOverride',{width:+W,height:+H,deviceScaleFactor:1,mobile:true});
// 1. fresh profile
await send('Page.navigate',{url:base+'?cb='+Date.now()});
await wait("!!document.getElementById('introSheet')",60000);
await new Promise(r=>setTimeout(r,400)); await shot('1-card');
// 2. type the name and close the card
await ev("(function(){var i=document.querySelector('#introSheet #introName');if(!i)return 0;i.value='نيمو';i.dispatchEvent(new Event('input',{bubbles:true}));return 1})()");
await new Promise(r=>setTimeout(r,200)); await shot('2-name-typed');
await ev("(function(){var b=document.querySelector('#introSheet #introGo')||document.querySelector('#introSheet #introOk');if(b){b.click();return 1}return 0})()");
await wait("!document.getElementById('introSheet')",8000);
await new Promise(r=>setTimeout(r,400)); await shot('3-card-closed');
// 3. tap a different country, wait for the car and the env panel to settle
const before=await ev("(function(){var h=document.getElementById('heroCar');return h?(h.currentSrc||h.src).split('/').pop():''})()");
const tile=await ev("(function(){var b=document.querySelectorAll('#eSel button');for(var i=0;i<b.length;i++){if(!b[i].classList.contains('on')){b[i].click();return b[i].textContent.trim().slice(0,10)}}return null})()");
const changed=await wait("(function(){var h=document.getElementById('heroCar');var u=h?(h.currentSrc||h.src).split('/').pop():'';var b=document.getElementById('busy');var busyOn=b&&getComputedStyle(b).display!=='none';return !!u&&u!=="+JSON.stringify(before)+"&&!busyOn})()",25000);
await new Promise(r=>setTimeout(r,600)); await shot('4-country-tap');
console.log('TAP label='+label+' tile='+tile+' changed='+changed+' before='+before);
// 4. reload with the name saved
await send('Page.navigate',{url:base+'?cb='+Date.now()+'&r=1'});
const ready=await wait("!!(window.__race&&window.__race.ready)",60000);
await new Promise(r=>setTimeout(r,1200));
const sheet=await ev("!!document.getElementById('introSheet')");
await shot('5-reload-no-card');
console.log('RELOAD label='+label+' ready='+ready+' cardShownAgain='+sheet);
process.exit(0)
