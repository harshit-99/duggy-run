/** All UI CSS, scoped under `.dr-ui` and injected once as a single <style>. */

const CSS = /* css */ `
.dr-ui{
  --y:#ffb703;--y2:#ffd166;--o:#fb8500;--o2:#ffa94d;--t:#219ebc;--t2:#8ecae6;--d:#023047;--d2:#0b4f6c;
  --g:#3fb618;--g2:#7ae582;--r:#e63946;--r2:#ff6b6b;--w:#fff;--cream:#fff8e7;
  --bw:clamp(2.5px,.4vmin,8px);
  --sh:clamp(3px,.65vmin,13px);
  --sat:env(safe-area-inset-top,0px);--sab:env(safe-area-inset-bottom,0px);
  --sal:env(safe-area-inset-left,0px);--sar:env(safe-area-inset-right,0px);
  position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:10;
  font-family:'Arial Black','Segoe UI Black','Helvetica Neue',system-ui,sans-serif;font-weight:900;
  font-size:clamp(8px,2.4vmin,64px);line-height:1.15;color:var(--w);
  user-select:none;-webkit-user-select:none;-webkit-font-smoothing:antialiased;
  text-rendering:optimizeLegibility;
}
.dr-ui *,.dr-ui *::before,.dr-ui *::after{box-sizing:border-box}
.dr-ui .dr-ico{width:1em;height:1em;display:inline-block;vertical-align:-.14em;flex:none;overflow:visible}
.dr-ui .dr-ico.dr-ico-bike{width:1.45em}
.dr-ui .dr-out{-webkit-text-stroke:.16em var(--d);paint-order:stroke fill;text-shadow:0 .09em 0 var(--d)}
.dr-ui .dr-out-s{-webkit-text-stroke:.12em var(--d);paint-order:stroke fill;text-shadow:0 .07em 0 var(--d)}
.dr-ui .dr-hide{display:none!important}

/* ---------------------------------------------------------------- layers */
.dr-ui .dr-layer{position:absolute;inset:0;display:none}
.dr-ui .dr-layer.dr-on{display:block}
.dr-ui .dr-dim{position:absolute;inset:0;pointer-events:auto;
  background:radial-gradient(ellipse at 50% 45%,rgba(2,48,71,.35),rgba(2,48,71,.78));
  animation:dr-fade .25s ease-out both}
.dr-ui .dr-layer.dr-on .dr-popin{animation:dr-popin .5s cubic-bezier(.2,1.5,.4,1) backwards}
.dr-ui .dr-layer.dr-on .dr-slidein-l{animation:dr-slidein-l .5s cubic-bezier(.2,1.3,.4,1) backwards}
.dr-ui .dr-layer.dr-on .dr-slidein-r{animation:dr-slidein-r .5s cubic-bezier(.2,1.3,.4,1) backwards}
.dr-ui .dr-layer.dr-on .dr-slidein-b{animation:dr-slidein-b .55s cubic-bezier(.2,1.3,.4,1) backwards}
.dr-ui .dr-layer.dr-on .dr-dropin{animation:dr-dropin .5s cubic-bezier(.2,1.4,.4,1) backwards}

/* ---------------------------------------------------------------- buttons */
.dr-ui .dr-btn{
  pointer-events:auto;cursor:pointer;font:inherit;font-size:1.25em;color:var(--w);
  display:inline-flex;align-items:center;justify-content:center;gap:.4em;position:relative;
  padding:.5em 1.05em;min-height:2.3em;border:var(--bw) solid var(--d);border-radius:.7em;
  background:linear-gradient(180deg,var(--y2) 0%,var(--y) 55%,#f2a400 100%);
  box-shadow:0 var(--sh) 0 var(--d),inset 0 -.22em 0 rgba(0,0,0,.16),inset 0 .18em 0 rgba(255,255,255,.5);
  text-transform:uppercase;letter-spacing:.03em;white-space:nowrap;line-height:1;
  -webkit-text-stroke:.14em var(--d);paint-order:stroke fill;text-shadow:0 .08em 0 var(--d);
  transition:transform .14s cubic-bezier(.3,1.6,.5,1),box-shadow .12s,filter .12s;
  -webkit-tap-highlight-color:transparent;outline:none;touch-action:manipulation;overflow:visible;
}
.dr-ui .dr-btn .dr-ico{filter:drop-shadow(0 .07em 0 var(--d))}
.dr-ui .dr-btn:hover:not(:disabled){transform:translateY(-.08em) scale(1.045);filter:brightness(1.07) saturate(1.1)}
.dr-ui .dr-btn:active:not(:disabled),.dr-ui .dr-btn.dr-kbd:not(:disabled){
  transform:translateY(var(--sh)) scale(.98);
  box-shadow:0 0 0 var(--d),inset 0 -.12em 0 rgba(0,0,0,.16),inset 0 .14em 0 rgba(255,255,255,.4)}
.dr-ui .dr-btn:focus-visible{outline:var(--bw) dashed var(--w);outline-offset:.2em}
.dr-ui .dr-btn:disabled{cursor:not-allowed;filter:grayscale(.85) brightness(.9);opacity:.85}
.dr-ui .dr-btn.dr-o{background:linear-gradient(180deg,var(--o2) 0%,var(--o) 60%,#e57200 100%)}
.dr-ui .dr-btn.dr-t{background:linear-gradient(180deg,#5cc4e0 0%,var(--t) 60%,#1a7fa0 100%)}
.dr-ui .dr-btn.dr-g{background:linear-gradient(180deg,#8ef06a 0%,#4cc71e 55%,#2f9e10 100%)}
.dr-ui .dr-btn.dr-r{background:linear-gradient(180deg,#ff8080 0%,var(--r) 60%,#c1121f 100%)}
.dr-ui .dr-btn.dr-dk{background:linear-gradient(180deg,#1d6c8f 0%,var(--d2) 60%,var(--d) 100%)}
.dr-ui .dr-btn.dr-w{background:linear-gradient(180deg,#fff 0%,#f1f5f9 60%,#d9e2ea 100%);color:var(--d);-webkit-text-stroke:0;text-shadow:none}
.dr-ui .dr-btn.dr-big{font-size:2em;padding:.45em 1.2em;border-radius:.6em}
.dr-ui .dr-btn.dr-sm{font-size:1em;padding:.45em .8em;min-height:2.2em}
.dr-ui .dr-btn.dr-icon{padding:0;width:2.5em;height:2.5em;min-height:0}
.dr-ui .dr-btn.dr-wide{width:100%}
.dr-ui .dr-btn.dr-pulse:not(:disabled){animation:dr-pulse 1.4s ease-in-out infinite}
.dr-ui .dr-btn.dr-pulse:hover,.dr-ui .dr-btn.dr-pulse:active,.dr-ui .dr-btn.dr-pulse.dr-kbd,
.dr-ui .dr-btn.dr-gift-btn:hover,.dr-ui .dr-btn.dr-gift-btn:active{animation:none}
.dr-ui .dr-btn.dr-shine{overflow:hidden}
.dr-ui .dr-btn.dr-shine::after{content:'';position:absolute;top:-20%;bottom:-20%;width:30%;left:-40%;
  background:linear-gradient(90deg,transparent,rgba(255,255,255,.55),transparent);transform:skewX(-20deg);
  animation:dr-shine 2.8s ease-in-out infinite;pointer-events:none}
.dr-ui .dr-btn .dr-sub{display:block;font-size:.42em;letter-spacing:.05em;margin-top:.25em;-webkit-text-stroke:.16em var(--d)}
.dr-ui .dr-btn .dr-col{display:flex;flex-direction:column;align-items:flex-start;line-height:1}

/* ---------------------------------------------------------------- shared bits */
.dr-ui .dr-panel{pointer-events:auto;position:relative;color:var(--d);background:var(--cream);
  border:var(--bw) solid var(--d);border-radius:1.1em;
  box-shadow:0 var(--sh) 0 var(--d),0 1.2em 2.4em rgba(2,48,71,.35);padding:1.1em 1.2em}
.dr-ui .dr-ribbon{position:absolute;left:50%;top:0;transform:translate(-50%,-62%) rotate(-2deg);
  background:linear-gradient(180deg,var(--o2),var(--o));border:var(--bw) solid var(--d);border-radius:.55em;
  box-shadow:0 var(--sh) 0 var(--d);padding:.25em 1em;font-size:1.6em;color:var(--w);white-space:nowrap;
  -webkit-text-stroke:.14em var(--d);paint-order:stroke fill;text-shadow:0 .07em 0 var(--d)}
.dr-ui .dr-ribbon.dr-t{background:linear-gradient(180deg,#5cc4e0,var(--t))}
.dr-ui .dr-ribbon.dr-r{background:linear-gradient(180deg,#ff8080,var(--r))}
.dr-ui .dr-ribbon.dr-g{background:linear-gradient(180deg,#8ef06a,#4cc71e)}
.dr-ui .dr-pill{display:inline-flex;align-items:center;gap:.35em;padding:.25em .75em .25em .3em;
  background:rgba(2,48,71,.82);border:var(--bw) solid var(--d);border-radius:2em;
  box-shadow:0 var(--sh) 0 var(--d),inset 0 .15em 0 rgba(255,255,255,.15);font-size:1.3em;color:var(--w);
  -webkit-text-stroke:.12em var(--d);paint-order:stroke fill;white-space:nowrap}
.dr-ui .dr-pill .dr-ico{font-size:1.35em}
.dr-ui .dr-pill .dr-num{min-width:1.5em;text-align:left;display:inline-block}
.dr-ui .dr-topright{position:absolute;top:calc(.8em + var(--sat));right:calc(.9em + var(--sar));display:flex;gap:.6em;align-items:center}
.dr-ui .dr-key{display:inline-flex;align-items:center;justify-content:center;min-width:1.9em;height:1.9em;padding:0 .4em;
  background:linear-gradient(#fff,#e3eef4);color:var(--d);border:calc(var(--bw)*.8) solid var(--d);border-radius:.4em;
  box-shadow:0 .16em 0 var(--d);font-size:.8em;line-height:1}
.dr-ui .dr-key .dr-ico{font-size:.95em}

/* ---------------------------------------------------------------- loading */
.dr-ui .dr-loading{pointer-events:auto;flex-direction:column;align-items:center;justify-content:center;gap:2em;
  background:radial-gradient(circle at 50% 40%,#bfe6f5 0%,#8ecae6 45%,#219ebc 100%)}
.dr-ui .dr-loading.dr-on{display:flex}
.dr-ui .dr-loading::before{content:'';position:absolute;inset:-50%;
  background:repeating-conic-gradient(from 0deg,rgba(255,255,255,.13) 0 10deg,transparent 10deg 20deg);
  animation:dr-spin 40s linear infinite;pointer-events:none}
.dr-ui .dr-loadbar{position:relative;width:min(28em,70vw);height:2em;background:rgba(2,48,71,.55);
  border:var(--bw) solid var(--d);border-radius:2em;box-shadow:0 var(--sh) 0 var(--d);overflow:hidden}
.dr-ui .dr-loadfill{position:absolute;inset:0;transform-origin:left center;transform:scaleX(0);
  background:repeating-linear-gradient(-45deg,var(--y) 0 1em,var(--o) 1em 2em);transition:transform .25s ease-out;
  animation:dr-stripes .8s linear infinite}
.dr-ui .dr-loadtxt{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:1em;z-index:1}
.dr-ui .dr-loaddog{font-size:3.4em;animation:dr-hop .5s ease-in-out infinite alternate}
.dr-ui .dr-loadhint{font-size:1.1em;opacity:.95}

/* ---------------------------------------------------------------- logo */
.dr-ui .dr-logo{position:relative;display:flex;flex-direction:column;align-items:center;line-height:.9;filter:drop-shadow(0 .35em .35em rgba(2,48,71,.25))}
.dr-ui .dr-logo-l1{display:flex;font-size:5.4em;letter-spacing:-.02em}
.dr-ui .dr-logo-l1 span{display:inline-block;color:var(--y);
  -webkit-text-stroke:.13em var(--d);paint-order:stroke fill;
  text-shadow:0 .045em 0 #e07a00,0 .09em 0 #c96a00,0 .13em 0 var(--d),0 .2em .08em rgba(2,48,71,.35);
  transform:rotate(var(--r,0deg));animation:dr-letter .7s cubic-bezier(.2,1.6,.4,1) both,dr-wobble 3s ease-in-out infinite;
  animation-delay:calc(var(--i)*70ms),calc(.8s + var(--i)*150ms)}
.dr-ui .dr-logo-l2{position:relative;display:flex;align-items:center;gap:.25em;margin-top:-.05em;font-size:3.1em;
  padding:.06em .45em .12em;background:linear-gradient(180deg,#5cc4e0,var(--t));border:var(--bw) solid var(--d);
  border-radius:.35em;box-shadow:0 var(--sh) 0 var(--d);--rot:-3deg;transform:rotate(var(--rot));
  animation:dr-popin .6s .45s cubic-bezier(.2,1.6,.4,1) backwards}
.dr-ui .dr-logo-l2 b{color:var(--w);-webkit-text-stroke:.13em var(--d);paint-order:stroke fill;text-shadow:0 .08em 0 var(--d);letter-spacing:.06em}
.dr-ui .dr-logo-l2 .dr-ico{color:var(--y);font-size:.75em;filter:drop-shadow(0 .06em 0 var(--d))}
.dr-ui .dr-logo-l2 .dr-ico:first-child{transform:rotate(-25deg)}
.dr-ui .dr-logo-l2 .dr-ico:last-child{transform:rotate(25deg)}
.dr-ui .dr-logo-dog{position:absolute;right:-.9em;top:-.55em;font-size:2.6em;--rot:14deg;transform:rotate(var(--rot));
  animation:dr-popin .5s .9s cubic-bezier(.2,1.6,.4,1) backwards;filter:drop-shadow(0 .06em 0 var(--d))}

/* ---------------------------------------------------------------- menu */
.dr-ui .dr-menu-col{position:absolute;left:calc(2.2em + var(--sal));top:calc(.8em + var(--sat));bottom:calc(.8em + var(--sab));
  width:29em;max-width:calc(100% - 3em);display:flex;flex-direction:column;justify-content:center;align-items:stretch;gap:1em}
.dr-ui .dr-menu-col .dr-logo{align-self:center;margin-bottom:.6em}
.dr-ui .dr-play{font-size:2.3em;padding:.38em .6em;justify-content:center;gap:.45em}
.dr-ui .dr-play .dr-ico{font-size:1.05em}
.dr-ui .dr-play .dr-col{align-items:center}
.dr-ui .dr-row{display:flex;gap:.7em}
.dr-ui .dr-row>.dr-btn{flex:1 1 0;min-width:0}
.dr-ui .dr-levels-wrap{pointer-events:auto;background:rgba(2,48,71,.55);border:var(--bw) solid var(--d);border-radius:.9em;
  box-shadow:0 var(--sh) 0 var(--d);padding:.4em .5em .3em}
.dr-ui .dr-levels-title{font-size:.85em;margin:0 0 .3em .3em;letter-spacing:.08em}
.dr-ui .dr-levels{position:relative;display:flex;gap:.45em;overflow-x:auto;overflow-y:hidden;padding:.15em .15em .55em;touch-action:pan-x;
  scrollbar-width:thin;scrollbar-color:var(--y) transparent;scroll-behavior:smooth}
.dr-ui .dr-levels::-webkit-scrollbar{height:.45em}
.dr-ui .dr-levels::-webkit-scrollbar-thumb{background:var(--y);border-radius:1em}
.dr-ui .dr-lvl{font-size:1em;flex:none;width:2.9em;height:3.2em;min-height:0;padding:.2em 0 0;flex-direction:column;gap:.1em;border-radius:.6em;
  background:linear-gradient(180deg,#5cc4e0 0%,var(--t) 60%,#1a7fa0 100%);box-shadow:0 .2em 0 var(--d)}
.dr-ui .dr-lvl .dr-n{font-size:1.25em}
.dr-ui .dr-lvl .dr-stars{display:flex;gap:.04em;font-size:.62em;color:rgba(255,255,255,.35)}
.dr-ui .dr-lvl .dr-stars .dr-ico.dr-lit{color:var(--y)}
.dr-ui .dr-lvl.dr-sel{background:linear-gradient(180deg,var(--y2) 0%,var(--y) 55%,#f2a400 100%);transform:translateY(-.1em) scale(1.06)}
.dr-ui .dr-lvl:active:not(:disabled){transform:translateY(.2em)}
.dr-ui .dr-howto{position:absolute;right:calc(1.2em + var(--sar));bottom:calc(1.2em + var(--sab));width:17em;font-size:.95em;padding:1em 1em .8em}
.dr-ui .dr-howto h3{margin:0 0 .5em;font-size:1.1em;color:var(--o);-webkit-text-stroke:.1em var(--d);paint-order:stroke fill;letter-spacing:.04em}
.dr-ui .dr-ctl{display:grid;grid-template-columns:auto 1fr;gap:.38em .6em;align-items:center;font-size:.92em}
.dr-ui .dr-ctl .dr-keys{display:flex;gap:.25em;justify-content:flex-end}
.dr-ui .dr-ctl-tip{margin-top:.6em;font-size:.78em;color:var(--d2);display:flex;gap:.35em;align-items:center}
.dr-ui .dr-ctl-tip .dr-ico{color:var(--o);font-size:1.3em}
.dr-ui .dr-touch-only{display:none}
.dr-ui .dr-gift-btn{font-size:1em;width:2.9em;height:2.9em;padding:0;animation:dr-wiggle 1.6s ease-in-out infinite}
.dr-ui .dr-gift-btn .dr-ico{font-size:1.6em}

/* ---------------------------------------------------------------- daily popup */
.dr-ui .dr-center{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;padding:2em}
.dr-ui .dr-daily{width:20em;text-align:center;padding-top:2.2em}
.dr-ui .dr-daily .dr-gift{font-size:5em;display:inline-block;animation:dr-hop .6s ease-in-out infinite alternate}
.dr-ui .dr-daily .dr-amt{font-size:2.4em;margin:.15em 0 .1em;color:var(--y);display:flex;align-items:center;justify-content:center;gap:.25em}
.dr-ui .dr-daily .dr-amt .dr-ico{font-size:.9em}
.dr-ui .dr-daily p{margin:.2em 0 1em;font-size:.95em;color:var(--d2)}
.dr-ui .dr-burst{position:absolute;inset:0;pointer-events:none;z-index:50}
.dr-ui .dr-burst .dr-ico{position:absolute;left:0;top:0;font-size:2.2em;will-change:transform}

/* ---------------------------------------------------------------- generic modal screens */
.dr-ui .dr-modal-wrap{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:2em;
  padding:calc(2.4em + var(--sat)) calc(1.2em + var(--sar)) calc(1em + var(--sab)) calc(1.2em + var(--sal));pointer-events:none}
.dr-ui .dr-pause-panel{width:18em;display:flex;flex-direction:column;gap:.85em;padding-top:2.2em}
.dr-ui .dr-pause-panel .dr-btn{font-size:1.35em}
.dr-ui .dr-pause-panel .dr-btn.dr-big{font-size:1.9em}
.dr-ui .dr-modal-wrap .dr-howto{position:relative;right:auto;bottom:auto}

/* ---------------------------------------------------------------- settings */
.dr-ui .dr-settings{width:28em;padding-top:2.4em;display:flex;flex-direction:column;gap:1em}
.dr-ui .dr-set-row{display:grid;grid-template-columns:1.6em 6.6em 1fr 2.8em;align-items:center;gap:.6em;font-size:1.05em}
.dr-ui .dr-set-row>.dr-ico{font-size:1.4em;color:var(--t)}
.dr-ui .dr-set-row .dr-val{text-align:right;font-size:.9em;color:var(--d2)}
.dr-ui .dr-range{-webkit-appearance:none;appearance:none;pointer-events:auto;width:100%;height:1.2em;margin:0;cursor:pointer;
  background:linear-gradient(90deg,var(--o) 0 var(--p,50%),#cfe8f3 var(--p,50%) 100%);
  border:var(--bw) solid var(--d);border-radius:1em;outline:none;touch-action:none}
.dr-ui .dr-range::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:2em;height:2em;border-radius:50%;
  background:radial-gradient(circle at 35% 30%,#fff3c4,var(--y) 55%,#e89b00);border:var(--bw) solid var(--d);box-shadow:0 .15em 0 var(--d);cursor:grab}
.dr-ui .dr-range::-moz-range-thumb{width:1.7em;height:1.7em;border-radius:50%;
  background:radial-gradient(circle at 35% 30%,#fff3c4,var(--y) 55%,#e89b00);border:var(--bw) solid var(--d);box-shadow:0 .15em 0 var(--d);cursor:grab}
.dr-ui .dr-range::-moz-range-track{background:transparent;border:0}
.dr-ui .dr-seg{display:flex;grid-column:3 / 5;background:var(--d);border:var(--bw) solid var(--d);border-radius:.7em;overflow:hidden;
  box-shadow:0 .18em 0 var(--d);pointer-events:auto}
.dr-ui .dr-seg button{flex:1;font:inherit;font-size:.95em;padding:.45em .5em;border:0;cursor:pointer;color:rgba(255,255,255,.6);
  background:transparent;-webkit-tap-highlight-color:transparent;touch-action:manipulation;transition:background .15s,color .15s}
.dr-ui .dr-seg button.dr-sel{background:linear-gradient(180deg,var(--y2),var(--y));color:var(--w);
  -webkit-text-stroke:.14em var(--d);paint-order:stroke fill;border-radius:.45em}

/* ---------------------------------------------------------------- result */
.dr-ui .dr-result{width:min(42em,100%);display:grid;grid-template-columns:minmax(0,1fr) 18em;gap:1.3em;align-items:center;padding:2.7em 1.3em 1.3em}
.dr-ui .dr-result .dr-ribbon{font-size:1.7em}
.dr-ui .dr-result-left{display:flex;flex-direction:column;align-items:stretch;text-align:center;min-width:0}
.dr-ui .dr-result .dr-btn.dr-big{font-size:1.6em;padding:.45em .6em}
.dr-ui .dr-result .dr-row .dr-btn.dr-sm{flex-direction:column;gap:.2em;font-size:.9em;padding:.45em .3em}
.dr-ui .dr-result .dr-row .dr-btn.dr-sm .dr-ico{font-size:1.35em}
.dr-ui .dr-sunburst{position:absolute;left:50%;top:42%;width:70em;height:70em;margin:-35em 0 0 -35em;pointer-events:none;
  background:repeating-conic-gradient(from 0deg,rgba(255,209,102,.28) 0 9deg,transparent 9deg 18deg);
  -webkit-mask-image:radial-gradient(circle,#000 10%,transparent 60%);mask-image:radial-gradient(circle,#000 10%,transparent 60%);
  animation:dr-spin 30s linear infinite}
.dr-ui .dr-result-stars{display:flex;justify-content:center;align-items:flex-end;gap:.3em;margin:.1em 0 .5em;color:#d5dde3}
.dr-ui .dr-result-stars .dr-ico{font-size:3.4em}
.dr-ui .dr-result-stars .dr-ico:nth-child(2){font-size:4.3em;margin-bottom:.15em}
.dr-ui .dr-result-stars .dr-ico.dr-lit{color:var(--y);animation:dr-star .55s cubic-bezier(.2,1.8,.4,1) both;animation-delay:var(--d,0s)}
.dr-ui .dr-result-dog{font-size:4.2em;margin:-.1em 0 .1em}
.dr-ui .dr-result-dog.dr-sad{animation:dr-run-away 1.2s ease-in-out infinite alternate}
.dr-ui .dr-stats{display:flex;flex-direction:column;gap:.18em;font-size:.95em;margin:0;text-align:left;
  background:#fff;border:calc(var(--bw)*.8) solid #d6e4ec;border-radius:.8em;padding:.5em .8em}
.dr-ui .dr-stat{display:flex;align-items:center;gap:.5em;opacity:0;animation:dr-slidein-l .35s ease-out both;animation-delay:var(--d,0s)}
.dr-ui .dr-stat .dr-ico{color:var(--t);font-size:1.05em}
.dr-ui .dr-stat .dr-lbl{flex:1;color:var(--d2)}
.dr-ui .dr-stat .dr-v{color:var(--d)}
.dr-ui .dr-stat.dr-total{border-top:calc(var(--bw)*.8) dashed #d6e4ec;margin-top:.2em;padding-top:.35em;font-size:1.35em}
.dr-ui .dr-stat.dr-total .dr-lbl{color:var(--d)}
.dr-ui .dr-stat.dr-total .dr-v{color:var(--o);-webkit-text-stroke:.1em var(--d);paint-order:stroke fill;display:flex;align-items:center;gap:.25em}
.dr-ui .dr-x2{font-size:1.2em}
.dr-ui .dr-x2 .dr-ico{font-size:1.25em}
.dr-ui .dr-result-hint{display:flex;align-items:center;justify-content:center;gap:.4em;margin:0 0 .2em;font-size:1.05em;color:var(--o);text-align:center;
  -webkit-text-stroke:.08em var(--d);paint-order:stroke fill;animation:dr-pulse 1.4s ease-in-out infinite}
.dr-ui .dr-result .dr-actions{display:flex;flex-direction:column;gap:.75em}

/* ---------------------------------------------------------------- garage */
.dr-ui .dr-topbar{position:absolute;top:calc(.9em + var(--sat));left:calc(1em + var(--sal));right:calc(1em + var(--sar));
  display:flex;align-items:center;justify-content:space-between;gap:1em;pointer-events:none}
.dr-ui .dr-title{font-size:2.4em;color:var(--y);-webkit-text-stroke:.13em var(--d);paint-order:stroke fill;
  text-shadow:0 .06em 0 #c96a00,0 .12em 0 var(--d);transform:rotate(-2deg);letter-spacing:.04em}
.dr-ui .dr-garage-side{position:absolute;right:calc(1em + var(--sar));top:calc(5.2em + var(--sat));width:21em;padding:1em 1em .9em}
.dr-ui .dr-garage-side h3{margin:0 0 .45em;font-size:1.05em;color:var(--t);letter-spacing:.05em;display:flex;align-items:center;gap:.35em}
.dr-ui .dr-garage-side .dr-bname{font-size:1.45em;margin:0 0 .5em;color:var(--o);-webkit-text-stroke:.1em var(--d);paint-order:stroke fill}
.dr-ui .dr-swatches{display:flex;flex-wrap:wrap;gap:.5em;margin-bottom:.9em}
.dr-ui .dr-swatch{pointer-events:auto;width:2.3em;height:2.3em;border-radius:50%;border:var(--bw) solid var(--d);cursor:pointer;padding:0;
  box-shadow:0 .18em 0 var(--d),inset 0 -.3em 0 rgba(0,0,0,.18),inset 0 .25em 0 rgba(255,255,255,.35);
  display:flex;align-items:center;justify-content:center;color:#fff;font-size:1em;transition:transform .15s cubic-bezier(.3,1.6,.5,1);
  -webkit-tap-highlight-color:transparent;touch-action:manipulation}
.dr-ui .dr-swatch:hover{transform:scale(1.12)}
.dr-ui .dr-swatch.dr-sel{transform:scale(1.18);outline:calc(var(--bw)*.9) solid var(--y);outline-offset:.12em}
.dr-ui .dr-swatch .dr-ico{filter:drop-shadow(0 0 .08em var(--d)) drop-shadow(0 0 .08em var(--d))}
.dr-ui .dr-upg{display:grid;grid-template-columns:1.5em 1fr auto;grid-template-rows:auto auto;column-gap:.55em;row-gap:.2em;align-items:center;
  padding:.45em 0;border-top:calc(var(--bw)*.7) dashed #d6e4ec}
.dr-ui .dr-upg>.dr-ico{grid-row:1 / 3;font-size:1.5em;color:var(--t)}
.dr-ui .dr-upg .dr-upg-name{font-size:.95em}
.dr-ui .dr-upg .dr-pips{display:flex;gap:.22em;grid-column:2}
.dr-ui .dr-upg .dr-pip{width:1.15em;height:.65em;border-radius:.25em;background:#d6e4ec;border:calc(var(--bw)*.6) solid var(--d)}
.dr-ui .dr-upg .dr-pip.dr-lit{background:linear-gradient(180deg,#8ef06a,#3fb618)}
.dr-ui .dr-upg .dr-btn{grid-column:3;grid-row:1 / 3;font-size:.95em;min-width:5.6em}
.dr-ui .dr-cards{position:absolute;left:calc(1em + var(--sal));right:calc(22.8em + var(--sar));bottom:calc(1.1em + var(--sab));
  display:flex;gap:.8em;align-items:flex-end;pointer-events:none}
.dr-ui .dr-card{flex:1 1 0;min-width:0;max-width:17em;font-size:.9em;padding:1.75em .8em .8em;display:flex;flex-direction:column;gap:.35em;
  transition:transform .2s cubic-bezier(.3,1.6,.5,1)}
.dr-ui .dr-card.dr-sel{background:linear-gradient(180deg,#fffbe9,#ffefb8);transform:translateY(-.5em)}
.dr-ui .dr-card.dr-sel::before{content:'';position:absolute;inset:calc(var(--bw)*-2.2);border-radius:1.3em;border:var(--bw) solid var(--y);pointer-events:none;
  animation:dr-glow 1.6s ease-in-out infinite}
.dr-ui .dr-card-badge{position:absolute;left:50%;top:0;width:3.3em;height:3.3em;margin:-1.75em 0 0 -1.65em;border-radius:50%;
  display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 40% 35%,#fff,#e3eef4);
  border:var(--bw) solid var(--d);box-shadow:0 .18em 0 var(--d)}
.dr-ui .dr-card-badge .dr-ico{font-size:1.55em;filter:drop-shadow(0 .05em 0 var(--d))}
.dr-ui .dr-card.dr-sel .dr-card-badge{background:radial-gradient(circle at 40% 35%,#fff3c4,var(--y))}
.dr-ui .dr-card-name{font-size:1.08em;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.dr-ui .dr-card-desc{font-size:.72em;color:var(--d2);font-family:system-ui,'Segoe UI',sans-serif;font-weight:700;line-height:1.25;min-height:2.5em;
  display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.dr-ui .dr-bars{display:flex;flex-direction:column;gap:.22em;margin:.1em 0 .35em}
.dr-ui .dr-bar{display:grid;grid-template-columns:6em minmax(0,1fr);align-items:center;gap:.4em;font-size:.72em;color:var(--d2)}
.dr-ui .dr-bar-track{position:relative;height:1em;border-radius:.5em;background:#d6e4ec;border:calc(var(--bw)*.6) solid var(--d);overflow:hidden}
.dr-ui .dr-bar-pot,.dr-ui .dr-bar-cur{position:absolute;left:0;top:0;bottom:0;transform-origin:left center;width:100%}
.dr-ui .dr-bar-pot{background:rgba(251,133,0,.28)}
.dr-ui .dr-bar-cur{background:linear-gradient(180deg,var(--y2),var(--o))}
.dr-ui .dr-card .dr-btn{font-size:.98em;min-height:2.2em;padding:.5em .4em;gap:.3em}
.dr-ui .dr-card .dr-btn .dr-ico{font-size:1.1em}
.dr-ui .dr-flashpop{animation:dr-popin .45s cubic-bezier(.2,1.6,.4,1) backwards}

/* ---------------------------------------------------------------- HUD */
.dr-ui .dr-hud{position:absolute;inset:0;display:none}
.dr-ui .dr-hud.dr-on{display:block}
.dr-ui .dr-hud-tl{position:absolute;top:calc(.7em + var(--sat));left:calc(.8em + var(--sal));display:flex;align-items:center;gap:.5em}
.dr-ui .dr-hud-tl .dr-btn.dr-icon{font-size:1em;width:2.6em;height:2.6em;border-radius:.75em}
.dr-ui .dr-hud-tl .dr-btn .dr-ico{font-size:1.2em}
.dr-ui .dr-chip{display:inline-flex;align-items:center;gap:.35em;height:2.1em;padding:0 .7em;font-size:1.05em;border:var(--bw) solid var(--d);border-radius:.6em;
  background:rgba(2,48,71,.8);box-shadow:0 .2em 0 var(--d);-webkit-text-stroke:.12em var(--d);paint-order:stroke fill;white-space:nowrap}
.dr-ui .dr-chip.dr-lvlchip{background:linear-gradient(180deg,var(--y2),var(--y))}
.dr-ui .dr-chip .dr-ico{color:var(--y2)}
.dr-ui .dr-timer{font-variant-numeric:tabular-nums;min-width:4.4em}
.dr-ui .dr-hud-coins{position:absolute;top:calc(.7em + var(--sat));right:calc(.8em + var(--sar))}
.dr-ui .dr-hud-coins .dr-pill{font-size:1.35em}

.dr-ui .dr-mission{position:absolute;top:calc(.55em + var(--sat));left:50%;width:max(14em,min(25em,calc(100vw - 37em)));transform:translateX(-50%);
  display:flex;flex-direction:column;align-items:center}
.dr-ui .dr-mission-title{font-size:1.45em;letter-spacing:.05em;display:flex;align-items:center;gap:.3em}
.dr-ui .dr-mission-title .dr-ico{color:var(--y);font-size:.9em;filter:drop-shadow(0 .08em 0 var(--d))}
.dr-ui .dr-gap{position:relative;width:calc(100% - 2.6em);margin:.35em 2.6em 0 0;height:1.35em;
  background:rgba(2,48,71,.6);border:var(--bw) solid var(--d);border-radius:1em;box-shadow:0 .2em 0 var(--d)}
.dr-ui .dr-gap-fill{position:absolute;top:.16em;bottom:.16em;left:.16em;right:.16em;border-radius:1em;transform-origin:right center;
  background:#4cc71e;box-shadow:inset 0 .14em 0 rgba(255,255,255,.4);will-change:transform}
.dr-ui .dr-gap-run{position:absolute;top:0;bottom:0;left:.5em;right:.5em;pointer-events:none}
.dr-ui .dr-gap-runner{position:absolute;inset:0;will-change:transform}
.dr-ui .dr-gap-bike{position:absolute;left:0;top:50%;width:2.15em;height:2.15em;margin:-1.075em 0 0 -1.075em;border-radius:50%;
  display:flex;align-items:center;justify-content:center;background:#fff;color:var(--d);border:var(--bw) solid var(--d);box-shadow:0 .14em 0 var(--d)}
.dr-ui .dr-gap-bike .dr-ico{font-size:1.25em}
.dr-ui .dr-gap-dog{position:absolute;right:-2.75em;top:50%;width:2.6em;height:2.6em;margin-top:-1.3em;border-radius:50%;
  display:flex;align-items:center;justify-content:center;background:var(--y);border:var(--bw) solid var(--d);box-shadow:0 .14em 0 var(--d)}
.dr-ui .dr-gap-dog .dr-ico{font-size:2.05em}
.dr-ui .dr-stam{position:absolute;left:12%;right:12%;bottom:-.55em;height:.42em;border-radius:.3em;background:var(--d);overflow:hidden}
.dr-ui .dr-stam i{position:absolute;inset:0;background:var(--r2);transform-origin:left center}
.dr-ui .dr-mission.dr-escaping .dr-gap{animation:dr-redblink .5s steps(2) infinite}
.dr-ui .dr-alert{margin-top:.55em;font-size:1.2em;padding:.2em .8em;border-radius:.6em;border:var(--bw) solid var(--d);box-shadow:0 .18em 0 var(--d);
  -webkit-text-stroke:.12em var(--d);paint-order:stroke fill;white-space:nowrap;display:none}
.dr-ui .dr-alert.dr-on{display:block}
.dr-ui .dr-alert.dr-esc{background:var(--r);animation:dr-blink .55s steps(2) infinite}
.dr-ui .dr-alert.dr-tired{background:linear-gradient(180deg,#8ef06a,#3fb618);animation:dr-throb .6s ease-in-out infinite}

.dr-ui .dr-catch{position:absolute;left:50%;top:calc(47% - 3.2em);width:7em;margin-left:-3.5em;display:flex;flex-direction:column;align-items:center;
  opacity:0;transform:scale(.4);transition:opacity .15s,transform .25s cubic-bezier(.2,1.6,.4,1)}
.dr-ui .dr-catch.dr-on{opacity:1;transform:scale(1)}
.dr-ui .dr-catch-ring{position:relative;width:5em;height:5em}
.dr-ui .dr-catch-ring svg{position:absolute;inset:0;width:100%;height:100%;transform:rotate(-90deg)}
.dr-ui .dr-catch-ring .dr-ico{position:absolute;left:50%;top:50%;font-size:2.2em;margin:-.5em 0 0 -.5em;color:var(--w);filter:drop-shadow(0 .07em 0 var(--d));animation:dr-throb .35s ease-in-out infinite}
.dr-ui .dr-catch-lbl{margin-top:.2em;font-size:1.15em;color:var(--g2)}

.dr-ui .dr-turn{position:absolute;left:50%;top:calc(17% + 1.5em + var(--sat));width:30em;margin-left:-15em;display:none;flex-direction:column;align-items:center;gap:.1em}
.dr-ui .dr-turn.dr-on{display:flex;animation:dr-popin .45s cubic-bezier(.2,1.6,.4,1) backwards}
.dr-ui .dr-turn .dr-bigchev{font-size:4.2em;width:1.4em;filter:drop-shadow(0 .05em 0 rgba(2,48,71,.6))}
.dr-ui .dr-turn.dr-left .dr-bigchev{animation:dr-nudge-l .55s ease-in-out infinite}
.dr-ui .dr-turn.dr-right .dr-bigchev{animation:dr-nudge-r .55s ease-in-out infinite}
.dr-ui .dr-turn-txt{font-size:1.7em;color:var(--y);letter-spacing:.03em}

.dr-ui .dr-minimap{position:absolute;left:calc(1em + var(--sal));bottom:calc(1em + var(--sab));width:clamp(84px,7.4em,440px);aspect-ratio:1;height:auto;
  border-radius:50%;border:calc(var(--bw)*1.35) solid var(--d);box-shadow:0 var(--sh) 0 var(--d),0 .5em 1.2em rgba(0,0,0,.25);
  background:radial-gradient(circle at 50% 45%,#c4ebae,#9fd685 70%,#86c56c);overflow:hidden}
.dr-ui .dr-minimap canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
.dr-ui .dr-minimap::after{content:'';position:absolute;inset:0;border-radius:50%;
  box-shadow:inset 0 0 0 calc(var(--bw)*.8) rgba(255,255,255,.6),inset 0 .5em .8em rgba(2,48,71,.25);pointer-events:none}

.dr-ui .dr-speedo-wrap{position:absolute;right:calc(1em + var(--sar));bottom:calc(1em + var(--sab));width:9.4em;display:flex;flex-direction:column;align-items:center;gap:.45em}
.dr-ui .dr-speedo{position:relative;width:9.4em;height:9.4em;border-radius:50%;border:calc(var(--bw)*1.3) solid var(--d);
  background:radial-gradient(circle at 50% 40%,rgba(11,79,108,.92),rgba(2,48,71,.92) 70%);box-shadow:0 var(--sh) 0 var(--d),0 .5em 1.2em rgba(0,0,0,.25)}
.dr-ui .dr-speedo svg{position:absolute;inset:0;width:100%;height:100%}
.dr-ui .dr-speed-num{position:absolute;left:0;right:0;top:31%;text-align:center;font-size:3em;line-height:1;font-variant-numeric:tabular-nums;
  -webkit-text-stroke:.1em var(--d);paint-order:stroke fill;text-shadow:0 .06em 0 var(--d)}
.dr-ui .dr-speed-unit{position:absolute;left:0;right:0;top:64%;text-align:center;font-size:.95em;color:var(--y2);letter-spacing:.06em}
.dr-ui .dr-nitro{position:relative;width:100%;height:1.45em;border-radius:1em;background:rgba(2,48,71,.8);border:var(--bw) solid var(--d);box-shadow:0 .2em 0 var(--d);overflow:hidden}
.dr-ui .dr-nitro-fill{position:absolute;inset:.14em .14em .14em 1.6em;border-radius:1em;transform-origin:left center;will-change:transform;
  background:linear-gradient(180deg,#a5f3ff,#00b4d8 55%,#0077b6);box-shadow:inset 0 .14em 0 rgba(255,255,255,.5)}
.dr-ui .dr-nitro>.dr-ico{position:absolute;left:.28em;top:50%;margin-top:-.5em;font-size:1em;color:var(--y)}
.dr-ui .dr-nitro.dr-active{animation:dr-nitroglow .25s ease-in-out infinite alternate}
.dr-ui .dr-nitro.dr-active .dr-nitro-fill{background:linear-gradient(180deg,#fff,#ffd166 45%,#fb8500)}
.dr-ui .dr-nitro.dr-full{box-shadow:0 .2em 0 var(--d),0 0 .7em #48cae4}

.dr-ui .dr-speedlines{position:absolute;inset:-12%;opacity:0;transition:opacity .3s;pointer-events:none;
  background:
    repeating-conic-gradient(from 0deg at 50% 50%,transparent 0deg 5deg,rgba(255,255,255,.55) 5deg 5.5deg,transparent 5.5deg 11deg),
    repeating-conic-gradient(from 2.5deg at 50% 50%,transparent 0deg 7deg,rgba(255,240,200,.35) 7deg 7.4deg,transparent 7.4deg 13deg);
  -webkit-mask-image:radial-gradient(ellipse 50% 50% at 50% 50%,transparent 55%,rgba(0,0,0,.6) 75%,#000 100%);
  mask-image:radial-gradient(ellipse 50% 50% at 50% 50%,transparent 55%,rgba(0,0,0,.6) 75%,#000 100%)}
.dr-ui .dr-speedlines.dr-on{opacity:1;animation:dr-streak .16s steps(2) infinite}

/* ---------------------------------------------------------------- flash / toasts / skip */
.dr-ui .dr-fx{position:absolute;inset:0;pointer-events:none}
.dr-ui .dr-flash{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);font-size:4.6em;white-space:nowrap;letter-spacing:.03em;color:var(--y);
  -webkit-text-stroke:.13em var(--d);paint-order:stroke fill;text-shadow:0 .06em 0 var(--d),0 .1em 0 var(--d),0 .2em .2em rgba(2,48,71,.35)}
.dr-ui .dr-flash.dr-good{color:var(--g2)}
.dr-ui .dr-flash.dr-bad{color:var(--r2)}
.dr-ui .dr-flash>span{display:inline-block;animation:dr-flashin .55s cubic-bezier(.2,1.7,.4,1) both}
.dr-ui .dr-flash.dr-out>span{animation:dr-flashout .3s ease-in both}
.dr-ui .dr-toasts{position:absolute;right:calc(1em + var(--sar));top:calc(32% + var(--sat));display:flex;flex-direction:column;align-items:flex-end;gap:.4em}
.dr-ui .dr-toast{font-size:1.2em;padding:.28em .8em;background:linear-gradient(180deg,var(--o2),var(--o));border:var(--bw) solid var(--d);
  border-radius:.6em;box-shadow:0 .18em 0 var(--d);-webkit-text-stroke:.12em var(--d);paint-order:stroke fill;white-space:nowrap;
  animation:dr-toastin .4s cubic-bezier(.2,1.5,.4,1) both}
.dr-ui .dr-toast:nth-child(3n+2){background:linear-gradient(180deg,#5cc4e0,var(--t))}
.dr-ui .dr-toast:nth-child(3n+3){background:linear-gradient(180deg,#8ef06a,#3fb618)}
.dr-ui .dr-toast.dr-out{animation:dr-toastout .35s ease-in both}
.dr-ui .dr-skip{position:absolute;left:50%;bottom:calc(1.4em + var(--sab));transform:translateX(-50%);display:none;align-items:center;gap:.5em;
  font-size:1.15em;padding:.4em 1.1em;background:rgba(2,48,71,.75);border:var(--bw) solid var(--d);border-radius:2em;
  -webkit-text-stroke:.1em var(--d);paint-order:stroke fill;white-space:nowrap}
.dr-ui .dr-skip.dr-on{display:flex;animation:dr-blinksoft 1.3s ease-in-out infinite}

/* ---------------------------------------------------------------- touch devices */
@media (pointer:coarse){
  .dr-ui .dr-key-only{display:none!important}
  .dr-ui .dr-touch-only{display:block}
  .dr-ui .dr-minimap{bottom:auto;top:calc(3.9em + var(--sat));left:calc(.8em + var(--sal));width:clamp(72px,5.8em,300px)}
  .dr-ui .dr-speedo-wrap{bottom:auto;top:calc(8.4em + var(--sat));right:calc(1.2em + var(--sar));font-size:.66em}
  .dr-ui .dr-toasts{top:calc(42% + var(--sat))}
  .dr-ui .dr-howto{width:16em}
}
@media (max-aspect-ratio:3/2){
  .dr-ui .dr-menu .dr-howto{display:none}
}
@media (max-aspect-ratio:81/50) and (orientation:landscape){
  .dr-ui .dr-cards{display:grid;grid-template-columns:1fr 1fr}
  .dr-ui .dr-card{max-width:none}
  .dr-ui .dr-card-desc{display:none}
}
@media (orientation:portrait){
  .dr-ui .dr-menu-col{left:50%;margin-left:-14.5em}
  .dr-ui .dr-cards{flex-wrap:wrap;right:calc(1em + var(--sar))}
  .dr-ui .dr-card{flex:1 1 40%}
  .dr-ui .dr-garage-side{top:auto;bottom:calc(50% + 1em);left:0;right:0;margin:0 auto}
  .dr-ui .dr-modal-wrap{flex-direction:column}
  .dr-ui .dr-pause-wrap .dr-howto{display:none}
  .dr-ui .dr-result{grid-template-columns:1fr}
}
@media (prefers-reduced-motion:reduce){
  .dr-ui *,.dr-ui *::before,.dr-ui *::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important}
}

/* ---------------------------------------------------------------- keyframes */
@keyframes dr-fade{from{opacity:0}to{opacity:1}}
@keyframes dr-popin{0%{opacity:0;transform:scale(.55) rotate(var(--rot,0deg))}60%{opacity:1;transform:scale(1.06) rotate(var(--rot,0deg))}100%{opacity:1;transform:scale(1) rotate(var(--rot,0deg))}}
@keyframes dr-slidein-l{from{opacity:0;transform:translateX(-2.5em)}to{opacity:1;transform:none}}
@keyframes dr-slidein-r{from{opacity:0;transform:translateX(2.5em)}to{opacity:1;transform:none}}
@keyframes dr-slidein-b{from{opacity:0;transform:translateY(3em)}to{opacity:1;transform:none}}
@keyframes dr-dropin{from{opacity:0;transform:translateY(-2.5em)}to{opacity:1;transform:none}}
@keyframes dr-letter{0%{opacity:0;transform:translateY(-1.2em) rotate(var(--r,0deg)) scale(.6)}70%{opacity:1;transform:translateY(.08em) rotate(var(--r,0deg)) scale(1.06)}100%{opacity:1;transform:rotate(var(--r,0deg))}}
@keyframes dr-wobble{0%,100%{transform:rotate(var(--r,0deg)) translateY(0)}50%{transform:rotate(calc(var(--r,0deg) * -.6)) translateY(-.05em)}}
@keyframes dr-pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.045)}}
@keyframes dr-throb{0%,100%{transform:scale(1)}50%{transform:scale(1.1)}}
@keyframes dr-shine{0%,55%{left:-40%}85%,100%{left:130%}}
@keyframes dr-spin{to{transform:rotate(360deg)}}
@keyframes dr-stripes{to{background-position:2.83em 0}}
@keyframes dr-hop{from{transform:translateY(0) rotate(-4deg)}to{transform:translateY(-.18em) rotate(4deg)}}
@keyframes dr-wiggle{0%,70%,100%{transform:rotate(0)}75%{transform:rotate(-12deg) scale(1.08)}85%{transform:rotate(12deg) scale(1.08)}92%{transform:rotate(-6deg)}}
@keyframes dr-star{0%{opacity:0;transform:scale(0) rotate(-120deg)}70%{opacity:1;transform:scale(1.35) rotate(12deg)}100%{opacity:1;transform:scale(1) rotate(0)}}
@keyframes dr-run-away{from{transform:translateX(-.25em) rotate(-6deg)}to{transform:translateX(.25em) rotate(6deg)}}
@keyframes dr-glow{0%,100%{opacity:.4}50%{opacity:1}}
@keyframes dr-blink{0%{opacity:1}100%{opacity:.35}}
@keyframes dr-blinksoft{0%,100%{opacity:1}50%{opacity:.45}}
@keyframes dr-redblink{0%{border-color:var(--d);box-shadow:0 .2em 0 var(--d)}100%{border-color:var(--r);box-shadow:0 .2em 0 var(--d),0 0 .8em var(--r)}}
@keyframes dr-nudge-l{0%,100%{transform:translateX(0)}50%{transform:translateX(-.18em)}}
@keyframes dr-nudge-r{0%,100%{transform:translateX(0)}50%{transform:translateX(.18em)}}
@keyframes dr-nitroglow{from{box-shadow:0 .2em 0 var(--d),0 0 .4em #ffd166}to{box-shadow:0 .2em 0 var(--d),0 0 1.2em #fb8500}}
@keyframes dr-streak{0%{transform:rotate(0) scale(1)}100%{transform:rotate(2.6deg) scale(1.05)}}
@keyframes dr-flashin{0%{opacity:0;transform:scale(.2) rotate(-8deg)}55%{opacity:1;transform:scale(1.22) rotate(3deg)}75%{transform:scale(.94) rotate(-1deg)}100%{opacity:1;transform:scale(1) rotate(0)}}
@keyframes dr-flashout{from{opacity:1;transform:scale(1)}to{opacity:0;transform:scale(1.5) translateY(-.2em)}}
@keyframes dr-toastin{from{opacity:0;transform:translateX(120%) scale(.8)}to{opacity:1;transform:none}}
@keyframes dr-toastout{from{opacity:1;transform:none}to{opacity:0;transform:translateX(60%)}}
`;

let injected = false;

export function injectStyles(): void {
  if (injected || typeof document === 'undefined') return;
  injected = true;
  const style = document.createElement('style');
  style.id = 'duggy-ui-style';
  style.textContent = CSS;
  document.head.appendChild(style);
}
