(() => {
  "use strict";
  const dataEl = document.getElementById("demo-data");
  if (!dataEl) return;
  const D = JSON.parse(dataEl.textContent);
  const T = D.text;
  const $ = id => document.getElementById(id);
  const fmt = (s, ...args) => s.replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)]));

  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (D.kind === "subtitle") {
    const input = $("sub-input"), offset = $("sub-offset"), output = $("sub-output");
    const format = $("sub-format"), threshold = $("sub-threshold"), status = $("sub-status");
    const checks = $("sub-checks"), button = $("sub-download");
    let current = null;
    let fileRequest = 0;

    class DemoError extends Error {}
    const fail = (key, ...args) => { throw new DemoError(fmt(T[key], ...args)); };

    function parseTime(h, m, s, ms) {
      if (+m > 59 || +s > 59) fail("badTime");
      return ((+h * 60 + +m) * 60 + +s) * 1000 + +ms;
    }
    function parse(raw) {
      if (raw.length > 20000) fail("tooLarge");
      let text = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
      if (!text) fail("empty");
      const blocks = text.split(/\n[ \t]*\n/);
      let vtt = false;
      if (/^WEBVTT(?:[ \t].*)?(?:\n|$)/.test(blocks[0])) {
        vtt = true;
        const header = blocks.shift().split("\n");
        if (header.length > 1) fail("unsupported");
      }
      if (!blocks.length) fail("empty");
      if (blocks.length > 10) fail("tooMany");
      const cues = blocks.map((block, i) => {
        const lines = block.split("\n");
        let index = 0;
        if (lines[0] && !lines[0].includes("-->")) {
          if (!vtt && !/^\d+$/.test(lines[0].trim())) fail("badBlock", i + 1);
          index = 1;
        }
        const timing = (lines[index] || "").trim();
        const re = vtt
          ? /^(?:(\d{2,}):)?(\d{2}):(\d{2})\.(\d{3})[ \t]+-->[ \t]+(?:(\d{2,}):)?(\d{2}):(\d{2})\.(\d{3})$/
          : /^(\d{2,}):(\d{2}):(\d{2}),(\d{3})[ \t]+-->[ \t]+(\d{2,}):(\d{2}):(\d{2}),(\d{3})$/;
        const m = timing.match(re);
        if (!m) {
          if (timing.includes("-->")) fail("unsupported");
          fail("badBlock", i + 1);
        }
        const start = parseTime(m[1] || 0, m[2], m[3], m[4]);
        const end = parseTime(m[5] || 0, m[6], m[7], m[8]);
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) fail("badTime");
        if (end <= start) fail("badDuration", i + 1);
        let content = lines.slice(index + 1).join("\n");
        if (/<[^>]*>|\{\\[^}]*\}/.test(content) || content.includes("-->")) fail("unsupported");
        if (vtt) {
          content = content.replace(/&(amp|lt|gt|nbsp|lrm|rlm);/g, (_, e) => ({amp:"&",lt:"<",gt:">",nbsp:"\u00a0",lrm:"\u200e",rlm:"\u200f"}[e]));
        }
        return {start, end, content};
      });
      for (let i = 1; i < cues.length; i++) {
        if (cues[i].start < cues[i-1].start) fail("unsorted");
      }
      return cues;
    }
    function time(ms, vtt) {
      const pad = (n, w=2) => String(n).padStart(w, "0");
      const h = Math.floor(ms / 3600000);
      const m = Math.floor(ms / 60000) % 60;
      const s = Math.floor(ms / 1000) % 60;
      return pad(h) + ":" + pad(m) + ":" + pad(s) + (vtt ? "." : ",") + pad(ms % 1000, 3);
    }
    function update() {
      current = null;
      checks.replaceChildren();
      button.disabled = true;
      try {
        const cues = parse(input.value);
        if (offset.value.trim() === "" || !Number.isFinite(Number(offset.value))) fail("badOffset");
        const seconds = Number(offset.value);
        if (Math.abs(seconds) > 86400) fail("badOffset");
        const shift = Math.round(seconds * 1000);
        const limit = Number(threshold.value);
        if (threshold.value.trim() === "" || !Number.isFinite(limit) || limit < 1 || limit > 100) fail("badThreshold");
        const shifted = cues.map(c => ({...c, start:c.start + shift, end:c.end + shift}));
        if (shifted.some(c => c.start < 0)) fail("negative");
        const vtt = format.value === "vtt";
        const rendered = shifted.map((c, i) => {
          const content = vtt ? c.content.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") : c.content;
          return (i+1) + "\n" + time(c.start,vtt) + " --> " + time(c.end,vtt) + "\n" + content;
        }).join("\n\n");
        const result = (vtt ? "WEBVTT\n\n" : "") + rendered + "\n";
        output.value = result;
        let warnings = 0;
        let latestEnd = -1;
        shifted.forEach((c,i) => {
          const issues = [];
          const count = Array.from(c.content.replace(/\s/g, "")).length;
          const speed = count / ((c.end-c.start)/1000);
          if (!c.content.trim()) issues.push(T.emptyCue);
          if (c.start < latestEnd) issues.push(T.overlap);
          if (speed > limit) issues.push(T.fast);
          latestEnd = Math.max(latestEnd, c.end);
          if (issues.length) warnings++;
          const li = document.createElement("li");
          li.className = issues.length ? "warning" : "ok";
          const title = document.createElement("strong");
          title.textContent = fmt(T.cue, i+1) + " · " + fmt(T.speed, speed.toFixed(1));
          const detail = document.createElement("span");
          detail.textContent = issues.length ? issues.join(" · ") : T.noIssues;
          li.append(title, detail);
          checks.appendChild(li);
        });
        current = result;
        button.disabled = false;
        status.className = "status";
        status.textContent = fmt(T.ready, shifted.length, warnings);
      } catch (e) {
        output.value = "";
        status.className = "status error";
        status.textContent = e instanceof DemoError ? e.message : T.genericError;
        if (!(e instanceof DemoError)) throw e;
      }
    }
    [input, offset, format, threshold].forEach(el => {
      el.addEventListener("input", update);
      el.addEventListener("change", update);
    });
    input.addEventListener("input", () => { fileRequest++; });
    $("sub-file").addEventListener("change", async e => {
      const file = e.target.files[0];
      if (!file) return;
      const request = ++fileRequest;
      try {
        if (!/\.(srt|vtt)$/i.test(file.name)) fail("badFile");
        if (file.size > 80000) fail("tooLarge");
        const buffer = await file.arrayBuffer();
        let text;
        try { text = new TextDecoder("utf-8", {fatal:true}).decode(buffer); }
        catch (_) { fail("badEncoding"); }
        parse(text);
        if (request !== fileRequest) return;
        input.value = text;
        offset.value = "0";
        update();
      } catch (err) {
        if (request !== fileRequest) return;
        // Disable export so a previous result cannot be mistaken for the rejected file.
        current = null;
        output.value = "";
        checks.replaceChildren();
        button.disabled = true;
        status.className = "status error";
        status.textContent = (err instanceof DemoError ? err.message : T.genericError) + " " + T.fileRetry;
      } finally {
        e.target.value = "";
      }
    });
    $("sub-sample").addEventListener("click", () => {
      fileRequest++;
      input.value = D.sample;
      offset.value = "0";
      threshold.value = D.threshold;
      format.value = "vtt";
      update();
    });
    button.addEventListener("click", () => {
      if (current === null) return;
      const ext = format.value === "vtt" ? "vtt" : "srt";
      download(new Blob([current], {type:(ext === "vtt" ? "text/vtt" : "application/x-subrip") + ";charset=utf-8"}), "subtitles-demo." + ext);
    });
    update();
  }

  if (D.kind === "brand") {
    const name = $("brand-name"), tagline = $("brand-tagline"), symbol = $("brand-symbol");
    const palette = $("brand-palette"), bg = $("brand-bg"), fg = $("brand-fg"), accent = $("brand-accent");
    const canvas = $("brand-canvas"), ctx = canvas.getContext("2d");
    const status = $("brand-status"), button = $("brand-download");
    const palettes = [
      ["#173f35","#fff8e8","#e8b86d"],
      ["#f4e9dc","#3e3040","#b85d45"],
      ["#e8eff8","#1d3557","#457b9d"]
    ];
    function rgb(hex) { return [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)); }
    function luminance(hex) {
      const c = rgb(hex).map(v => {
        v /= 255;
        return v <= 0.04045 ? v/12.92 : Math.pow((v+0.055)/1.055,2.4);
      });
      return 0.2126*c[0] + 0.7152*c[1] + 0.0722*c[2];
    }
    function contrast(a,b) {
      const x=luminance(a), y=luminance(b);
      return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);
    }
    function fitText(text, y, size, weight, color) {
      let s = size;
      const family = '"Noto Sans CJK TC","Noto Sans TC","PingFang TC","Microsoft JhengHei","Microsoft YaHei",sans-serif';
      do {
        ctx.font = weight + " " + s + "px " + family;
        if (ctx.measureText(text).width <= 420 || s <= 12) break;
        s -= 1;
      } while (s >= 12);
      ctx.fillStyle = color;
      ctx.fillText(text,256,y,420);
    }
    function drawSymbol() {
      ctx.save();
      ctx.translate(256,160);
      ctx.strokeStyle = accent.value;
      ctx.fillStyle = accent.value;
      ctx.lineWidth = 9;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (symbol.value === "leaf") {
        ctx.beginPath();
        ctx.moveTo(-48,48);
        ctx.bezierCurveTo(-65,-35,-5,-65,55,-55);
        ctx.bezierCurveTo(65,15,25,65,-48,48);
        ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-55,60); ctx.lineTo(30,-28); ctx.stroke();
      } else if (symbol.value === "sun") {
        ctx.beginPath(); ctx.arc(0,0,29,0,Math.PI*2); ctx.stroke();
        for(let i=0;i<8;i++) {
          const a=i*Math.PI/4;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a)*45,Math.sin(a)*45);
          ctx.lineTo(Math.cos(a)*62,Math.sin(a)*62);
          ctx.stroke();
        }
      } else {
        ctx.beginPath();
        ctx.moveTo(-65,45); ctx.lineTo(-22,-35); ctx.lineTo(8,10);
        ctx.lineTo(32,-20); ctx.lineTo(68,45); ctx.closePath();
        ctx.stroke();
        ctx.beginPath(); ctx.arc(35,-48,10,0,Math.PI*2); ctx.fill();
      }
      ctx.restore();
    }
    function render() {
      const n = name.value.trim();
      ctx.fillStyle = bg.value;
      ctx.fillRect(0,0,512,512);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      drawSymbol();
      fitText(n || T.unnamed,315,52,700,fg.value);
      ctx.fillStyle = accent.value;
      ctx.fillRect(226,365,60,4);
      fitText(tagline.value.trim(),405,23,400,fg.value);
      const ratio = contrast(bg.value,fg.value);
      // Truncate to two decimals so a value just below a threshold is not displayed as passing.
      const shown = (Math.floor(ratio*100)/100).toFixed(2);
      $("contrast-value").textContent = shown + ":1";
      $("contrast-result").textContent = ratio >= 4.5 ? T.passAA : ratio >= 3 ? T.passLarge : T.failContrast;
      $("contrast-result").className = ratio >= 4.5 ? "contrast pass" : "contrast fail";
      const swatches = $("swatches");
      swatches.replaceChildren();
      [bg,fg,accent].forEach((el,i) => {
        const div=document.createElement("div");
        const chip=document.createElement("span");
        chip.className="chip"; chip.style.backgroundColor=el.value;
        const label=document.createElement("span");
        label.textContent=T.colors[i] + " " + el.value.toUpperCase();
        div.append(chip,label); swatches.appendChild(div);
      });
      canvas.setAttribute("aria-label",fmt(T.previewLabel,n || T.unnamed));
      button.disabled = !n;
      status.className = n ? "status" : "status error";
      status.textContent = n ? T.brandReady : T.nameRequired;
    }
    palette.addEventListener("change", () => {
      if (palette.value === "custom") return;
      const p=palettes[Number(palette.value)];
      if(p) { bg.value=p[0]; fg.value=p[1]; accent.value=p[2]; render(); }
    });
    [bg,fg,accent].forEach(el => el.addEventListener("input",()=>{palette.value="custom";render();}));
    [name,tagline,symbol].forEach(el=>{el.addEventListener("input",render);el.addEventListener("change",render);});
    $("brand-swap").addEventListener("click",()=>{
      const old=bg.value; bg.value=fg.value; fg.value=old; palette.value="custom"; render();
    });
    $("brand-reset").addEventListener("click",()=>{
      name.value=D.name; tagline.value=D.tagline; symbol.value="leaf"; palette.value="0";
      [bg.value,fg.value,accent.value]=palettes[0]; render();
    });
    button.addEventListener("click",()=>{
      if(!name.value.trim()) return;
      canvas.toBlob(blob=>{
        if(blob) download(blob,"brand-demo-512.png");
        else {status.className="status error";status.textContent=T.genericError;}
      },"image/png");
    });
    render();
  }
})();
