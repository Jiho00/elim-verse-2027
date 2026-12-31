'use strict';

(() => {
  const $ = id => document.getElementById(id);
  const all = query => [...document.querySelectorAll(query)];
  const getCard = id => VERSES.find(entry => entry.id === id);
  const white = '#ffffff', transparent = 'transparent';
  const palette = [
    [white, '흰색'], ['#000000','검은색'], ['#f9d8e2', '분홍색'], ['#ffe4b7','살구색'],
    ['#fff3b4','연노랑'], ['#cbe6d1','연두색'], ['#c7e8ef','하늘색'], ['#e4d9ed','연보라'],
    [transparent, '투명 배경']
  ];
  const storageKey = 'elim.verse.2027.v1';
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const validColor = color => color === transparent || /^#[0-9a-f]{6}$/i.test(color);
  let local = true;
  let current, source, url, file, noticeTimer, encodeTimer, renderPromise;
  let busy = false, revision = 0, pending = 0;
  let color = white, size = 'phone', ratio = 20;
  const validRatio = n => Number.isFinite(n) && n >= 16 && n <= 22;
  const pixelHeight = (mode,r) => mode === 'phone' ? Math.round(1600*r/9) : 2500;
  // Keep most of the new space above the subject for a lock-screen clock.
  const topInset = height => Math.round((height-2500)*.655);

  function readState() {
    try {
      const data = JSON.parse(localStorage.getItem(storageKey) || '{}') || {};
      const valid = a => Array.isArray(a) ? [...new Set(a.filter(id => getCard(id)))] : [];
      return { seen:valid(data.seen), round:valid(data.round), options:data.options || {} };
    } catch {
      local = false;
      return {seen:[],round:[],options:{}};
    }
  }
  const state = readState();

  function remember() {
    state.options[current.id] = {color, size, ratio};
    try { localStorage.setItem(storageKey, JSON.stringify(state)); }
    catch { local = false; }
  }
  function notice(text, duration=3400) {
    clearTimeout(noticeTimer);
    $('status').hidden = !text;
    $('status').textContent = text;
    noticeTimer = setTimeout(() => $('status').hidden = true, duration);
  }
  function textColor(hex) {
    if (hex === transparent) return '#000000';
    const channels = [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)/255)
      .map(n => n <= .04045 ? n/12.92 : ((n+.055)/1.055)**2.4);
    const luminance = .2126*channels[0]+.7152*channels[1]+.0722*channels[2];
    return luminance > .17913 ? '#000000' : white;
  }

  function initPalette() {
    for (const [code,label] of palette) {
      const swatch = document.createElement('button');
      swatch.className = 'choice';
      swatch.type = 'button';
      swatch.title = label;
      swatch.dataset.color = code;
      swatch.setAttribute('aria-label',label);
      swatch.style.setProperty('--swatch',code);
      swatch.style.setProperty('--check',textColor(code));
      const chip = $('custom').nextElementSibling.cloneNode(true);
      if (code === transparent) chip.className = 'transparent';
      swatch.append(chip);
      $('palette').insertBefore(swatch,$('custom').parentElement);
      swatch.onclick = () => customize(code, size);
    }
    $('custom').addEventListener('input', e => customize(e.target.value, size, true));
    $('custom').addEventListener('change', e => customize(e.target.value, size));
    all('[data-size]').forEach(button => button.onclick = () => customize(color,button.dataset.size));
    const setRatio=(n, dragging=false)=>{
      if(busy) return;
      ratio=Math.max(16,Math.min(22,Math.round(n*10)/10));
      customize(color,'phone',dragging);
    };
    $('ratio').addEventListener('input',e=>setRatio(e.target.valueAsNumber,true));
    $('ratio').addEventListener('change',e=>setRatio(e.target.valueAsNumber));
    $('shorter').onclick=()=>setRatio(ratio-.1);
    $('longer').onclick=()=>setRatio(ratio+.1);
  }
  function reflect() {
    const found = palette.find(([code]) => code === color);
    $('colorName').textContent = found ? found[1] : color.toUpperCase();
    for (const button of all('[data-color]'))
      button.setAttribute('aria-pressed',String(button.dataset.color === color));
    const custom = $('custom').parentElement;
    custom.classList.toggle('selected',!found);
    custom.style.setProperty('--swatch',found ? white : color);
    custom.style.setProperty('--check',textColor(color));
    if (!found && $('custom').value !== color) $('custom').value = color;
    for (const b of all('[data-size]')) b.setAttribute('aria-pressed',String(b.dataset.size===size));
    const height=pixelHeight(size,ratio);
    $('zoom').style.aspectRatio='1600 / '+height;
    $('phoneSettings').hidden=size!=='phone';
    $('result').classList.toggle('wallpaper',size==='phone');
    $('ratioText').textContent='9:'+ratio;
    $('resolution').textContent='1600 × '+height+' px';
    $('ratio').value=String(ratio);
    $('ratio').setAttribute('aria-valuetext','가로 9, 세로 '+ratio);
    $('ratio').style.setProperty('--fill',(ratio-16)/6*100+'%');
    $('shorter').disabled=ratio<=16;
    $('longer').disabled=ratio>=22;
    $('zoom').classList.toggle('transparent',color===transparent);
    $('largeCard').classList.toggle('transparent',color===transparent);
  }

  // The exact text band of each original was measured at export. Only the ink
  // in that band changes. The artwork, typography and orange logo stay intact.
  function paint(canvas, image, verse, background, offset) {
    const ctx=canvas.getContext('2d');
    const scale=canvas.width/1600;
    ctx.drawImage(image,0,offset,canvas.width,2500*scale);
    if (textColor(background) === white) {
      ctx.globalCompositeOperation='source-atop';
      ctx.fillStyle=white;
      ctx.fillRect(0,Math.floor(verse.top*scale)+offset-2,canvas.width,Math.ceil((verse.end-verse.top)*scale)+5);
    }
    if (background !== transparent) {
      ctx.globalCompositeOperation='destination-over';
      ctx.fillStyle=background;
      ctx.fillRect(0,0,canvas.width,canvas.height);
    }
  }
  function png(image, verse, background, shape, length) {
    const canvas = document.createElement('canvas');
    canvas.width=1600;
    canvas.height=pixelHeight(shape,length);
    paint(canvas,image,verse,background,topInset(canvas.height));
    return new Promise((resolve, reject) => canvas.toBlob(blob => {
      canvas.width=canvas.height=0;
      if (blob) resolve(blob);
      else reject(new Error('Image encoding failed'));
    },'image/png'));
  }

  function loadImage(id) {
    const img = new Image();
    img.decoding = 'async';
    return new Promise((resolve,reject) => {
      img.onload = () => img.naturalWidth===1600 && img.naturalHeight===2500 ? resolve(img) : reject(new Error('Invalid dimensions'));
      img.onerror = reject;
      img.src = window.ELIM_OFFLINE?.[id] || './cards-'+id+'.webp';
    });
  }

  function mount(blob) {
    const prior=url;
    url=URL.createObjectURL(blob);
    const name = '홍콩엘림교회_2027_'+current.ref.replaceAll(' ','_').replace(':','-')+
      (size==='phone'?'_배경화면_9x'+ratio:'_말씀카드')+(color===transparent?'_투명':'')+'.png';
    const alt=current.ref+' · '+current.text;
    $('reference').textContent=current.ref;
    $('card').alt=alt;
    $('largeCard').alt=alt;
    $('card').onload=()=>{
      if (!$('save').hasAttribute('aria-disabled')) $('draft').hidden=true;
    };
    $('card').src=url;
    $('largeCard').src=url;
    $('save').href=url;
    $('save').download=name;
    $('save').removeAttribute('aria-disabled');
    $('share').disabled=false;
    file = null;
    if (typeof navigator.canShare === 'function' && navigator.share && window.File) {
      try {
        const candidate=new File([blob],name,{type:'image/png'});
        if (navigator.canShare({files:[candidate]})) file=candidate;
      } catch { /* Some embedded browsers only allow links. */ }
    }
    $('share').hidden=!file;
    if (prior) setTimeout(() => URL.revokeObjectURL(prior),1200);
  }
  function customize(nextColor,nextSize,sliding=false) {
    if (!current || busy) return;
    color=nextColor;
    size=nextSize;
    reflect();
    // While the slider moves, preview the same layout at display resolution.
    // The downloadable image is always encoded from the original, full size.
    const draft=$('draft');
    const h=pixelHeight(size,ratio);
    draft.width=480;
    draft.height=Math.round(h*.3);
    paint(draft,source,current,color,Math.round(topInset(h)*.3));
    draft.hidden=false;
    const token=++revision;
    $('save').setAttribute('aria-disabled','true');
    $('share').disabled=true;
    clearTimeout(encodeTimer);
    const encode=async () => {
      try {
        const blob=await png(source,current,color,size,ratio);
        if (token!==revision) return;
        mount(blob);
        remember();
      } catch {
        if (token!==revision) return;
        const last=state.options[current.id];
        color=last.color;
        size=last.size;
        ratio=last.ratio||20;
        $('draft').hidden=true;
        reflect();
        $('save').removeAttribute('aria-disabled');
        $('share').disabled=false;
        notice('이미지를 만들지 못했어요. 다시 시도해 주세요.');
      }
    };
    if (sliding) encodeTimer=setTimeout(() => {renderPromise=encode()},160);
    else renderPromise=encode();
  }
  function lock(locked,el) {
    busy=locked;
    $('site').classList.toggle('pending',locked);
    $('main').setAttribute('aria-busy',String(locked));
    all('[data-draw]').forEach(b=>b.classList.toggle('picked',locked && b===el));
    $('openLibrary').disabled=locked;
    $('zoom').disabled=locked;
    $('ratio').disabled=locked;
    if (locked) {
      $('save').setAttribute('aria-disabled','true');
      $('share').disabled=true;
    } else if (url) {
      $('save').removeAttribute('aria-disabled');
      $('share').disabled=false;
    }
  }
  function celebrate() {
    if(reducedMotion.matches) return;
    const layer=$('confetti');
    layer.replaceChildren();
    const shades=['#f69e75','#ffba32','#f1888a','#a7c989','#bcabe3'];
    for (let i=0;i<18;i++) {
      const piece=document.createElementNS('http://www.w3.org/2000/svg','svg');
      piece.innerHTML='<use href="#'+(i%4===0?'heart':'star')+'"/>';
      const side=i%2?-1:1;
      piece.style.cssText='left:'+(50+45*side)+'%;top:'+(10+Math.random()*78)+'%;'+
        '--x:'+side*(24+Math.random()*90)+'px;--y:'+(-90+Math.random()*135)+'px;'+
        '--d:'+(9+Math.random()*13)+'px;--a:'+side*90+'deg;animation-delay:'+Math.random()*.16+'s;color:'+shades[i%shades.length];
      layer.append(piece);
    }
    setTimeout(()=>layer.replaceChildren(),1450);
  }
  function page(to) {
    const home=to==='home';
    document.body.dataset.page=to;
    $('home').hidden=!home;
    $('result').hidden=home;
    document.querySelector('.return').hidden=home;
    window.scrollTo(0,0);
    $(home?'headline':'resultTitle').focus({preventScroll:true});
  }
  function pick() {
    if(state.round.length>=VERSES.length) state.round=[];
    const pool=VERSES.filter(c=>!state.round.includes(c.id));
    const candidates=pool.length>1 ? pool.filter(c=>c.id!==current?.id) : pool;
    return candidates[Math.floor(Math.random()*candidates.length)];
  }
  async function openCard(verse, trigger, fresh, navigating=false) {
    if(busy || !verse) return;
    if($('library').open) $('library').close();
    const fromHome=!$('home').hidden;
    const token=++pending;
    ++revision;
    clearTimeout(encodeTimer);
    notice('');
    const options=!fresh && state.options[verse.id];
    const bg=options&&validColor(options.color)?options.color:color;
    const shape=options?options.size==='phone'?'phone':'card':size;
    const length=options&&validRatio(options.ratio)?options.ratio:ratio;
    const selected=trigger?.classList.contains('cover')?trigger:document.querySelector('.middle');
    lock(true,selected);
    const slow=setTimeout(()=>notice('말씀카드를 준비하고 있어요…',15000),1000);
    const delay=fresh&&!reducedMotion.matches?(fromHome?430:180):0;
    try {
      const [image]=await Promise.all([loadImage(verse.id),new Promise(resolve=>setTimeout(resolve,delay))]);
      const blob=await png(image,verse,bg,shape,length);
      if(token!==pending) return;
      clearTimeout(slow);
      notice('');
      source=image;
      current=verse;
      color=bg;
      size=shape;
      ratio=length;
      $('draft').hidden=true;
      if(fresh) {
        state.round.push(verse.id);
        state.seen=[verse.id,...state.seen.filter(id=>id!==verse.id)];
      }
      remember();
      reflect();
      mount(blob);
      page('result');
      if(!navigating) {
        try { history[fromHome?'pushState':'replaceState']({elim:verse.id},''); } catch {}
      }
      const picture=$('zoom');
      picture.classList.remove('reveal');
      if(fresh){
        void picture.offsetWidth;
        picture.classList.add('reveal');
        celebrate();
      }
    } catch {
      if(token===pending) notice('카드를 불러오지 못했어요. 다시 시도해 주세요.',4800);
    } finally {
      clearTimeout(slow);
      if(token===pending) lock(false);
    }
  }
  function home() {
    ++pending;
    clearTimeout(encodeTimer);
    ++revision;
    lock(false);
    if($('viewer').open) $('viewer').close();
    if($('library').open) $('library').close();
    notice('');
    page('home');
  }
  function collection() {
    $('shelf').replaceChildren();
    $('bookNote').textContent=local?'이 브라우저에서 뽑은 말씀을 다시 볼 수 있어요.':'이 탭을 닫기 전까지 뽑은 말씀을 볼 수 있어요.';
    $('empty').hidden=state.seen.length!==0;
    for(const id of state.seen) {
      const verse=getCard(id);
      const button=document.createElement('button');
      const img=new Image();
      const mini=document.createElement('canvas');
      mini.width=320;
      mini.height=500;
      mini.setAttribute('aria-hidden','true');
      const saved=state.options[id]?.color;
      const bg=validColor(saved)?saved:verse.color;
      if(bg===transparent) mini.className='transparent';
      else mini.style.backgroundColor=bg;
      img.onload=()=>paint(mini,img,verse,bg,0);
      img.src=window.ELIM_MINI?.[id] || './mini-'+id+'.webp';
      button.append(mini,document.createTextNode(verse.ref));
      button.onclick=()=>openCard(verse,button,false);
      $('shelf').append(button);
    }
    $('library').showModal();
    $('library').scrollTop=0;
  }

  initPalette();
  all('[data-draw]').forEach(button => button.onclick=()=>{if(!busy) openCard(pick(),button,true)});
  all('[data-close]').forEach(button => button.onclick=()=>button.closest('dialog').close());
  all('dialog').forEach(dialog=>dialog.onclick=e=>{
    if(e.target!==dialog) return;
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) dialog.close();
  });
  all('[data-home]').forEach(button=>button.onclick=()=>{
    if(history.state?.elim && !$('result').hidden) history.back();
    else home();
  });
  window.addEventListener('popstate',e=>{
    home();
    if(e.state?.elim) openCard(getCard(e.state.elim),null,false,true);
  });
  $('openLibrary').onclick=collection;
  $('zoom').onclick=()=>{if(!busy && !$('save').hasAttribute('aria-disabled')) $('viewer').showModal()};
  $('save').onclick=async e=>{
    if (busy) {e.preventDefault();return}
    if ($('save').hasAttribute('aria-disabled')) {
      e.preventDefault();
      clearTimeout(encodeTimer);
      customize(color,size);
      const token=revision;
      await renderPromise;
      if(token===revision && !$('save').hasAttribute('aria-disabled')) $('save').click();
      return;
    }
    if(/KAKAOTALK|Instagram|FBAN|FBAV|Line\//i.test(navigator.userAgent)){
      $('viewer').showModal();
    } else if(matchMedia('(pointer:coarse)').matches) {
      notice('저장이 안 되면 카드를 크게 열고 이미지를 길게 눌러 주세요.',4500);
    }
  };
  $('share').onclick=async ()=>{
    if(!file || busy) return;
    try {await navigator.share({files:[file]})}
    catch(err){if(err.name!=='AbortError') $('viewer').showModal()}
  };
  if (history.state?.elim && getCard(history.state.elim)) openCard(getCard(history.state.elim), null, false, true);
})();
