(() => {
  'use strict';
  const $=s=>document.querySelector(s);
  const body=document.body, title=$('h1'), sub=$('.intro'), panel=$('.panel');
  const wave=$('#tide'), ink=$('#assembly'), liquid=$('#liquid'), motion=$('#motion');
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const fine=matchMedia('(any-pointer:fine) and (any-hover:hover)');
  const paper='#ece8e1', orange='#ff5a1f', tau=Math.PI*2;
  const clamp=(v,min=0,max=1)=>Math.min(max,Math.max(min,v));
  const smooth=t=>(t=clamp(t),t*t*(3-2*t));
  const random=(a,b)=>a+Math.random()*(b-a);
  let width=0,height=0,ratio=1,compact=false,running=!reduce.matches;
  let handle=0,prev=0,elapsed=0,lastPaint=-1,assembling=false;
  const mouse={x:-2000,y:-2000,shown:false,held:false,hover:false,text:false,dirty:false};
  const current={x:-1,y:-1,power:0};

  // The background is a perspective point grid. Its two families of travelling
  // waves meet at different angles, so the crests continually roll through it.
  function createSurface(){
    const gl=wave.getContext('webgl',{antialias:false,powerPreference:'low-power',
      alpha:true,depth:false,stencil:false,premultipliedAlpha:true,preserveDrawingBuffer:false});
    if(!gl)return null;
    const program=gl.createProgram();
    function add(type,source){
      const shader=gl.createShader(type);
      gl.shaderSource(shader,source);
      gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program,shader);
      gl.deleteShader(shader);
    }
    add(gl.VERTEX_SHADER, `
      precision highp float;
      attribute vec4 seed;
      uniform vec4 screen;
      uniform vec3 pointer;
      uniform vec2 phase;
      varying vec4 tint;
      void main() {
        float t=phase.x;
        float v=seed.y;
        float grain=seed.z;
        float small=screen.w;
        float z=mix(1.36,.76,v);
        float u=seed.x;
        float x=u/z;
        float swell=sin(u*4.4+v*3.2+t*.62+.52*cos(v*5.0-t*.44));
        float fold=cos(u*6.35-v*4.8-t*.52);
        float fine=cos(u*9.1+v*9.0+t*.8+fold);
        float roll=sin(2.7*u+v*5.7-t*.4);
        float surface=.64 + .33*(v-.5)+(.138*swell+.08*fold+.032*fine+.055*roll)/z;
        float edge=smoothstep(.17,.74,abs(x));
        float py=mix(.81+.19*v,surface,edge);
        py=mix(py, .815+(surface-.64)*.46,small);
        float spread=(1.0-phase.y);
        x+=spread*(grain-.5)*.36;
        py+=spread*(fract(137.31*grain)-.5)*.38;
        vec2 pos=vec2(x*.5+.5,py);
        vec2 dx=(pos-pointer.xy)*screen.xy;
        float r=length(dx);
        float warp=exp(-r*r/14000.)*pointer.z;
        pos+=dx/(r+1.)*(22.0+7.0*cos(r*.06-t*4.))*warp/screen.xy;
        vec3 ember=vec3(1.,.35294,.12157);
        vec3 ivory=vec3(.92549,.9098,.88235);
        float shine=pow(max(0.,.52+.48*sin(10.*v+2.2*u-t*.76+.92*fold)),6.);
        float band=pow(max(0.,cos(v*12.5+u*2.7+t*.37)),14.);
        float alpha=(.35+.33*grain+.26*shine+.21*band)*(.42+v*.92);
        alpha*=mix(.32,1.07,edge);
        alpha*=smoothstep(.0,.19,v)*(1.-smoothstep(.80,1.,v));
        alpha*=mix(1.,.90,small)*smoothstep(.29,.52,py)*(1.-smoothstep(.88,1.06,py));
        float radius=(1.0+v*1.62+grain*.46+.62*band)*mix(1.,.7,small);
        vec3 color=mix(ember,ivory,clamp(.42*shine+.06*band+.65*warp,0.,1.));
        if(seed.w>0.5){
          float y=fract(seed.y-t*(.005+.011*grain));
          pos=vec2(fract(seed.x+.014*sin(y*13.+t*.28)),y);
          alpha=(.10+.34*grain)*(.56+.44*sin(t*1.12+seed.x*939.));
          alpha*=smoothstep(.03,.18,y)*(1.-smoothstep(.84,1.,y));
          radius=.9+1.55*grain;
          color=mix(ember,ivory,step(.55,grain));
        }
        gl_Position=vec4(pos.x*2.-1.,1.-pos.y*2.,0.,1.);
        gl_PointSize=radius*screen.z;
        tint=vec4(color,clamp(alpha+warp*.15,0.,.94));
      }`);
    add(gl.FRAGMENT_SHADER, `
      precision mediump float;
      varying vec4 tint;
      void main(){
        float soft=1.-smoothstep(.27,.51,length(gl_PointCoord-.5));
        float a=tint.a*soft;
        gl_FragColor=vec4(tint.rgb*a,a);
      }`);
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const seed=gl.getAttribLocation(program,'seed'),screen=gl.getUniformLocation(program,'screen');
    const time=gl.getUniformLocation(program,'phase'),pointer=gl.getUniformLocation(program,'pointer');
    const buf=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,buf);
    gl.enableVertexAttribArray(seed);
    gl.vertexAttribPointer(seed,4,gl.FLOAT,false,0,0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    let count=0;
    function size(){
      const nx=Math.round(clamp(width/4.5,140,460)),nz=compact?86:141;
      const stars=Math.round(clamp(width*height/4100,70,620));
      count=nx*nz+stars;
      const data=new Float32Array(count*4);
      let index=0;
      for(let j=0;j<nz;j++){
        for(let i=0;i<nx;i++){
          data[index++]=(i/(nx-1)-.5)*2.85;
          data[index++]=j/(nz-1);
          data[index++]=Math.random();
          data[index++]=0;
        }
      }
      for(let n=0;n<stars;n++){
        data[index++]=Math.random();
        data[index++]=Math.random();
        data[index++]=Math.random();
        data[index++]=1;
      }
      gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
      gl.viewport(0,0,wave.width,wave.height);
      gl.uniform4f(screen,width,height,ratio,compact?1:0);
    }
    function draw(t,enter){
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(time,t,enter);
      gl.uniform3f(pointer,current.x/width,current.y/height,current.power);
      gl.drawArrays(gl.POINTS,0,count);
    }
    return {size,draw};
  }

  // A lower-density CPU renderer keeps motion available with WebGL disabled.
  function fallback(){
    const plain=document.createElement('canvas');
    plain.style.cssText='display:block;width:100%;height:100%';
    wave.after(plain);wave.hidden=true;
    const c=plain.getContext('2d');
    return {
      size(){
        plain.width=wave.width;plain.height=wave.height;
        c.setTransform(ratio,0,0,ratio,0,0);
      },
      draw(t,enter){
        c.clearRect(0,0,width,height);
        const nx=Math.ceil(Math.min(width/6,245));
        for(let j=0;j<64;j++){
          const v=j/63;
          c.globalAlpha=(.23+.20*v)*Math.sin(v*Math.PI)*(.3+.7*enter);
          c.fillStyle=j%19===1?paper:orange;
          for(let i=0;i<nx;i++){
            const x=i*width/(nx-1),u=x/width*2-1;
            const y=(.69+.33*(v-.5)+.132*Math.sin(u*4.6+v*3.1+t*.65)+
              .08*Math.cos(u*6.3-v*4.8-t*.52)+.025*Math.cos(u*10+v*9+t))*height;
            const r=(compact?1:1.25)+v*.9;
            c.fillRect(x,y,r,r);
          }
        }
      }
    };
  }
  let surface;
  try {surface=createSurface() || fallback()} catch {surface=fallback()}
  wave.addEventListener('webglcontextlost',e=>{
    e.preventDefault();
    if(!wave.hidden){surface=fallback();surface.size();surface.draw(elapsed,1)}
  });

  // The cursor is one isosurface built from damped liquid drops. Each trail
  // sample shrinks as it travels away from the pointer and rejoins on rest.
  const cursor=liquid.getContext('2d',{alpha:true,willReadFrequently:true});
  const chain=Array.from({length:8},()=>({x:0,y:0}));
  let radius=13,cr=1,bitmap=null;
  const blend=CSS.supports('mix-blend-mode','difference');
  function showPointer(e){
    if(!running || !fine.matches || e.pointerType==='touch' || !blend ||
       document.querySelector('dialog[open]')){hidePointer();return}
    const x=e.clientX,y=e.clientY;
    const el=e.target;
    mouse.hover=!!el.closest?.('button,a,.autocopy,label');
    mouse.text=!!el.closest?.('.field input,dd');
    if(!mouse.shown){
      for(const node of chain){node.x=x;node.y=y}
      current.x=x;current.y=y;
      mouse.shown=true;
      body.classList.add('lit');
    }
    mouse.x=x;mouse.y=y;mouse.dirty=true;
  }
  function hidePointer(){
    mouse.shown=false;mouse.held=false;
    body.classList.remove('lit');
  }
  function drawCursor(dt){
    if(!mouse.shown)return;
    const size=mouse.text ? 5 : (mouse.hover ? 20 : 13);
    const target=size*(mouse.held ? .63 : 1);
    const dist=Math.hypot(chain[7].x-mouse.x,chain[7].y-mouse.y);
    if(!mouse.dirty && dist<.05 && Math.abs(radius-target)<.01)return;
    radius+=(target-radius)*(1-Math.exp(-dt*18));
    const rect=panel.getBoundingClientRect();
    panel.style.setProperty('--mx',mouse.x-rect.left+'px');
    panel.style.setProperty('--my',mouse.y-rect.top+'px');
    liquid.style.transform='translate3d('+(mouse.x-110)+'px,'+(mouse.y-110)+'px,0)';
    const speed=1-Math.exp(-dt*47);
    chain[0].x=mouse.x;chain[0].y=mouse.y;
    for(let i=1;i<chain.length;i++){
      const last=chain[i-1],node=chain[i];
      node.x+=(last.x-node.x)*speed;
      node.y+=(last.y-node.y)*speed;
    }
    // Evaluate the scalar field only around the local trail, never full screen.
    const {data,width:n}=bitmap,mid=n/2;
    data.fill(0);
    const weights=[.63,.36,.26,.21,.17,.115,.085,.049];
    for(let i=0;i<chain.length;i++){
      const node=chain[i];
      const dx=node.x-mouse.x,dy=node.y-mouse.y;
      const travel=Math.hypot(dx,dy);
      const spread=1/(1+travel/144);
      const centerX=mid+dx*spread*cr,centerY=mid+dy*spread*cr;
      const r=radius*cr, weight=weights[i]*spread;
      const reach=r*2.1;
      const x0=clamp(Math.floor(centerX-reach),0,n),x1=clamp(Math.ceil(centerX+reach),0,n);
      const y0=clamp(Math.floor(centerY-reach),0,n),y1=clamp(Math.ceil(centerY+reach),0,n);
      for(let y=y0;y<y1;y++){
        let j=(y*n+x0)*4+3;
        const dy2=(y-centerY)**2;
        for(let x=x0;x<x1;x++,j+=4){
          const f=1-((x-centerX)**2+dy2)/(reach*reach);
          if(f>0)data[j]+=weight*f*f*f*248;
        }
      }
    }
    for(let k=3;k<data.length;k+=4){
      if(data[k]<36) data[k]=0;
      else {data[k-3]=data[k-2]=data[k-1]=255;data[k]=(data[k]-36)*18}
    }
    cursor.putImageData(bitmap,0,0);
    mouse.dirty=false;
  }

  // Sample the live headline at its actual font size and baseline. Particles
  // first pull together from a wide arc, settle as points, then resolve to type.
  const draw=ink.getContext('2d');
  let swarm=[],birth=0;
  function sample(){
    const mask=document.createElement('canvas');
    mask.width=Math.ceil(width);mask.height=Math.ceil(height);
    const c=mask.getContext('2d',{willReadFrequently:true});
    const style=getComputedStyle(title);
    const typeSize=parseFloat(style.fontSize);
    c.font=style.fontWeight+' '+style.fontSize+' '+style.fontFamily;
    c.letterSpacing=style.letterSpacing;
    c.textBaseline='alphabetic';
    c.fillStyle=paper;
    document.querySelectorAll('.word').forEach(word=>{
      const left=word.getBoundingClientRect().left;
      const baseline=word.querySelector('i').getBoundingClientRect().top;
      c.fillText(word.textContent,left,baseline);
    });
    const dot=$('.period').getBoundingClientRect();
    c.fillStyle=orange;
    c.beginPath();c.arc(dot.x+dot.width/2,dot.y+dot.height/2,dot.width/2,0,tau);c.fill();
    const pixels=c.getImageData(0,0,mask.width,mask.height).data;
    const step=clamp(typeSize/36,1.55,3.7);
    const box=title.getBoundingClientRect();
    const result=[];
    for(let y=Math.max(0,box.top-3);y<Math.min(box.bottom+3,height);y+=step){
      for(let x=Math.max(0,box.left-4);x<Math.min(box.right+4,width);x+=step){
        const k=(Math.floor(y)*mask.width+Math.floor(x))*4;
        if(pixels[k+3]<60)continue;
        const angle=random(0,tau);
        const dist=Math.pow(Math.random(),.76);
        const tone=pixels[k+1]<140;
        const spark=Math.random();
        result.push({x,y,
          ox:Math.cos(angle)*width*(.054+.58*dist),
          oy:Math.sin(angle)*height*(.075+.52*dist),
          spin:random(-.8,.8),phase:random(0,tau),
          start:random(0,.22)+.19*x/width,
          duration:random(.72,1.08),
          r:step*random(.61,.96),
          color:tone?orange:paper,
          hot:spark<.48,weight:random(.55,1)});
      }
    }
    return result;
  }
  function begin(){
    if(!running||document.hidden)return;
    birth=performance.now();assembling=true;
    body.classList.remove('entering');
    for(const element of [title,sub,panel])element.style.opacity=0;
    swarm=sample();
    ink.hidden=false;
    if(!swarm.length){finish();return}
    assemble(0);
    wake();
  }
  function finish(){
    assembling=false;
    body.classList.remove('entering');
    for(const el of [title,sub,panel]){
      el.style.removeProperty('opacity');
      el.style.removeProperty('transform');
    }
    ink.hidden=true;
    swarm=[];
  }
  function assemble(t){
    if(t>=2.04){finish();return}
    const solid=smooth((t-1.48)/.45);
    const form=smooth((t-.89)/.85);
    title.style.opacity=solid;
    sub.style.opacity=smooth((t-.80)/.7);
    panel.style.opacity=form;
    panel.style.transform='translateY('+(1-form)*22+'px)';
    ink.style.opacity=1-smooth((t-1.59)/.43);
    draw.clearRect(0,0,width,height);
    for(const s of swarm){
      const k=clamp((t-s.start)/s.duration);
      const d=1-smooth(k);
      const rad=d*s.spin+Math.sin(s.phase+t*2.3)*.09*d;
      const cos=Math.cos(rad),sin=Math.sin(rad);
      const x=s.x+(cos*s.ox-sin*s.oy)*d;
      const y=s.y+(sin*s.ox+cos*s.oy)*d;
      if(x<0||x>width||y<0||y>height)continue;
      const r=s.r*(1-d*.42);
      draw.globalAlpha=s.weight*(1-.43*d);
      draw.fillStyle=(s.hot && k<.85) ? orange : s.color;
      draw.fillRect(x-r/2,y-r/2,r,r);
    }
  }

  function resize(){
    const rect=wave.getBoundingClientRect();
    const altered=width!==rect.width || Math.abs(height-rect.height)>80;
    width=rect.width;height=rect.height;
    ratio=Math.min(devicePixelRatio||1,2,2350/width);
    compact=width<=700;
    wave.width=ink.width=Math.round(width*ratio);
    wave.height=ink.height=Math.round(height*ratio);
    draw.setTransform(ratio,0,0,ratio,0,0);
    cr=Math.min(devicePixelRatio||1,1.6);
    liquid.width=liquid.height=Math.round(220*cr);
    bitmap=cursor.createImageData(liquid.width,liquid.height);
    mouse.dirty=true;
    surface.size();
    if(assembling && altered)finish();
    surface.draw(elapsed,1);
    lastPaint=-1;
  }
  function tick(now){
    handle=0;
    if(!running||document.hidden)return;
    const dt=prev?clamp((now-prev)/1000,.002,.05):.016;
    prev=now;elapsed+=dt;
    const age=assembling?Math.max(0,(now-birth)/1000):3;
    if(assembling)assemble(age);
    drawCursor(dt);
    if(lastPaint<0 || now-lastPaint>=(compact?32:23)){
      const easing=1-Math.exp(-dt*12);
      current.x+=(mouse.x-current.x)*easing;
      current.y+=(mouse.y-current.y)*easing;
      current.power+=((mouse.shown?1:0)-current.power)*easing;
      surface.draw(elapsed,smooth((age-.34)/1.35));
      lastPaint=now;
    }
    wake();
  }
  function wake(){
    if(!handle&&running&&!document.hidden)handle=requestAnimationFrame(tick);
  }
  function setMotion(enable){
    running=enable;
    body.classList.toggle('paused',!running);
    const label=running?'Pause motion':'Play motion';
    motion.setAttribute('aria-label',label);
    motion.querySelector('span').textContent=label;
    if(!running){
      cancelAnimationFrame(handle);handle=0;
      hidePointer();finish();
      current.power=0;
      surface.draw(elapsed,1);
    }else{prev=0;wake()}
  }
  $('#replay').addEventListener('click',()=>{
    if(!running)setMotion(true);
    if(title.getBoundingClientRect().top<0)window.scrollTo(0,0);
    begin();
  });
  motion.addEventListener('click',()=>setMotion(!running));
  reduce.addEventListener('change',()=>setMotion(!reduce.matches));
  addEventListener('pointermove',showPointer,{passive:true});
  addEventListener('pointerdown',e=>{
    mouse.held=true;
    if(assembling && !e.target.closest?.('#replay'))finish();
    showPointer(e);
  },{passive:true});
  addEventListener('pointerup',()=>{mouse.held=false;mouse.dirty=true});
  addEventListener('pointercancel',hidePointer);
  addEventListener('blur',hidePointer);
  document.documentElement.addEventListener('pointerleave',hidePointer);
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){hidePointer();prev=0}
    else wake();
  });
  $('#help').addEventListener('click',hidePointer);
  addEventListener('resize',resize);
  addEventListener('scroll',()=>{mouse.dirty=true;if(assembling)finish()},{passive:true});
  document.addEventListener('keydown',e=>{
    if(assembling&&(e.key==='Tab'||e.key==='Escape'))finish();
    if(e.key==='Tab')hidePointer();
  });
  resize();
  setMotion(running);
  if(running){
    document.fonts.ready.then(()=>{
      if(body.classList.contains('entering') && !document.hidden)begin();
      else finish();
    });
  }
})();

