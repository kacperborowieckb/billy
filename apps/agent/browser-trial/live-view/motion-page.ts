const motionPage = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Motion</title><style>body{margin:0;font:700 120px monospace;overflow:hidden;background:#fff}main{padding:80px}div{position:absolute;width:200px;height:200px;background:#1f6f4a;top:500px}</style></head><body><main id="clock"></main><div id="box"></div><script>const draw=()=>{const now=Date.now();document.getElementById("clock").textContent=String(now);document.getElementById("box").style.left=(now/4%1160)+"px";requestAnimationFrame(draw)};draw()</script></body></html>`;

export const motionPageResponse = () =>
  new Response(motionPage, {
    headers: { "content-type": "text/html; charset=utf-8" },
  });
