/* PlayGamely • Зимняя площадь. Perspective in world units, X right, Y down, Z towards viewer.
   Tree, branch bases, needles, garland and hanging points share one camera. No idle redraws. */
function pine(branches, picked, miniature) {
  const canvas = miniature || document.getElementById('pine');
  const ctx = canvas.getContext('2d');
  const {PI, sin, cos, abs, max, min, round, hypot} = Math;
  const turn = 2*PI, W = 1000, H = 870, focus = 1750;
  let seed = 5785;
  const rand = () => (seed = seed*16807%2147483647)/2147483647;
  const surface = (w,h) => {
    const c=document.createElement('canvas');
    c.width=w; c.height=h;
    return c.getContext('2d');
  };
  const rect=(c,col,x,y,w,h)=>{c.fillStyle=col;c.fillRect(x,y,w,h)};
  function poly(c,col,...p){
    c.fillStyle=col; c.beginPath(); c.moveTo(p[0],p[1]);
    for(let i=2;i<p.length;i+=2)c.lineTo(p[i],p[i+1]);
    c.closePath(); c.fill();
  }
  function dot(c,col,x,y,r,v=r) {
    c.fillStyle=col; c.beginPath(); c.ellipse(x,y,r,v,0,0,turn); c.fill();
  }
  function fade(c,y,h,...colors){
    const g=c.createLinearGradient(0,y,0,y+h);
    colors.forEach((col,i)=>g.addColorStop(i/(colors.length-1),col));
    return g;
  }
  function light(c,x,y,r,color){
    const g=c.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,color+'ed');g.addColorStop(.2,color+'78');
    g.addColorStop(.52,color+'28');g.addColorStop(1,color+'00');
    rect(c,g,x-r,y-r,r*2,r*2);
  }
  function star(c,x,y,r,lit){
    if(lit)light(c,x,y,2.7*r,'#ffad34');
    const colors=lit?['#fffdda','#ffdc60','#f79428','#ffe997']:['#f2f8ff','#9cb4da','#577ea9','#c6e0f9'];
    for(let i=0;i<10;i++){
      const a=i*PI/5,b=a+PI/5,m=i%2?.46*r:r,n=1.46*r-m;
      poly(c,colors[(i+1)%4],x,y,x+sin(a)*m,y-cos(a)*m,x+sin(b)*n,y-cos(b)*n);
    }
    if(lit)dot(c,'#fff4bc',x,y,4);
  }
  function landscape(c){
    rect(c,fade(c,0,655,'#071432','#103468','#4566a3','#efa592'),0,0,W,H);
    light(c,792,162,215,'#6cafff');
    light(c,792,162,94,'#deeaff');
    dot(c,'#fff5d9',792,162,42);
    for(let i=0;i<340;i++){
      let x=rand()*W,y=rand()*480;
      if(hypot(x-792,y-162)<47)continue;
      let r=.35+rand()**5*1.8;
      if(i%23===0){
        light(c,x,y,10,'#aedcff');
        poly(c,'#d4ebff',x,y-6,x+1,y-1,x+5,y,x+1,y+1,x,y+6,x-1,y+1,x-5,y,x-1,y-1);
      }
      dot(c,'#def5ffbb',x,y,r);
    }
    // Fractally subdivided ridges with discontinuous snowy cornices.
    for(let row=0;row<3;row++){
      let up=[],ice=[];
      function ridge(a,b,u,v,n){
        if(n===0){up.push(a,b);ice.push(a,b+rand()*19+17+14*sin(a/37));return}
        const mid=(a+u)/2,h=(b+v)/2+(rand()-.5)*(u-a)*.51;
        ridge(a,b,mid,h,n-1);ridge(mid,h,u,v,n-1);
      }
      const heights=[[333,268,392,345,420,354,375,256,340],[391,451,398,466,500,473,420,440,346],[483,492,553,525,594,539,538,454,466]][row];
      for(let j=0;j<8;j++)ridge(j*125,heights[j],j*125+125,heights[j+1],5);
      poly(c,['#41649d','#284d83','#183964'][row],0,830,...up,W,heights[8],W,830);
      if(row<2){
        const lower=[];for(let j=ice.length-2;j>=0;j-=2)lower.push(ice[j]-15,ice[j+1]);
        poly(c,['#9dbdec','#648ac2'][row],...up,W,heights[8],W,heights[8]+21,...lower);
      }
    }
    function spruce(x,y,h,tone,snow){
      for(let j=9;j>=1;j--){
        const a=h*j/10,w=a*.27,b=y-h+a, f=rand()*.16;
        poly(c,tone,x,b-h*.23,x-w,b+f*h*.24,x-w*.49,b-2,x,b+5,x+w,b,x+w*.35,b-.12*h);
        if(snow)poly(c,snow,x,b-h*.20,x-w,b,x-w*.2,b-.065*h,x,b-.11*h,x+w*.8,b-.025*h);
      }
    }
    for(let row=0;row<2;row++)for(let i=0;i<100;i++){
      const x=rand()*W;
      spruce(x,586+row*74+30*sin(x*.018),70+rand()*146,row?'#0d244a':'#183764',row?'#476da0':null);
    }
    // Snow banks and little chalets on opposite hills.
    function bank(y,col,skew){
      const pts=[];
      for(let i=0;i<=100;i++)pts.push(i*10,y+sin(i/18)*21+skew*(i-50));
      poly(c,col,0,H,...pts,W,H);
    }
    bank(602,'#759ed5',-.8);
    function house(x,y,k) {
      c.save();c.translate(x,y); c.scale(k,k);
      light(c,0,-52,120,'#ff9d4e');
      rect(c,'#4e2c33',-53,-61,140,62);
      rect(c,'#723c31',-53,-56,76,56);
      poly(c,'#723c31',-53,-56,-14,-106,24,-56);
      poly(c,'#242039',-70,-48,-15,-111,56,-111,105,-48,19,-48,-15,-94);
      rect(c,'#352137',45,-121,13,32);
      rect(c,'#f7e2cc',43,-125,17,6);
      poly(c,'#c4ddfc',-73,-55,-17,-121,57,-121,106,-60,23,-60,-15,-105);
      poly(c,'#fff0da',-73,-55,-17,-121,-9,-117,-65,-53);
      for(const [u,v] of [[-39,-35],[-5,-35],[-21,-74],[36,-34],[64,-34]]){
        light(c,u+7,v+9,31,'#ff7b19'); rect(c,'#fff2a3',u,v,14,20);
        rect(c,'#bc632b',u+6,v,2,20);rect(c,'#bc632b',u,v+8,14,2);
      }
      for(let j=0;j<10;j++)dot(c,'#ffd075',20+j*8,-54,1.8);
      dot(c,'#ffe2ad88',0,6,67,6);
      c.restore();
    }
    house(820,574,.64);house(930,573,.9);
    bank(641,fade(c,619,210,'#b5d8ff','#688dcc'),.38);
    house(111,657,1.24);house(232,661,.81);
    for(const side of [0,1])for(let i=0;i<6;i++){
      const x=side?1000-rand()*70:rand()*33;
      spruce(x,726+rand()*65,150+rand()*275,'#091e3b','#799dcd');
    }
    bank(708,fade(c,682,170,'#d8eaff','#82ace1','#5274af'),-.3);
    for(let i=0;i<420;i++){
      const x=rand()*W,y=rand()*H;
      dot(c,y>740?'#ebf9ff77':'#def1ff99',x,y,.55+rand()**3*2);
    }
    dot(c,'#315d9a50',500,754,370,61);
    dot(c,'#1a346b60',500,753,316,37);
    for(let i=0;i<52;i++)dot(c,'#fffaff96',rand()*W,787+rand()*83,3+rand()*8,.7);
  }
  function gift(c,x,y,w,col) {
    const [front,side,top]=col;
    dot(c,'#213c7877',x+6,y,w*.83,w*.12);
    c.save();c.translate(x,y);c.scale(w/100,w/100);
    poly(c,front,-53,-78,18,-68,18,2,-53,-9);
    poly(c,side,18,-68,53,-83,53,-12,18,2);
    poly(c,top,-56,-84,-13,-98,56,-88,18,-72);
    poly(c,front,-56,-84,18,-72,18,-57,-56,-69);
    poly(c,side,18,-72,56,-88,56,-73,18,-57);
    poly(c,'#ffd479',-26,-79,-13,-77,-13,-3,-26,-5);
    poly(c,'#db872c',31,-77,40,-81,40,-7,31,-3);
    poly(c,'#ffe89d',-26,-79,13,-94,23,-92,-13,-77);
    for(const d of [-1,1]){
      c.save();c.scale(d,1);
      poly(c,'#ffcf64',0,-84,7,-102,24,-112,36,-105,34,-95,14,-88,27,-98,24,-104,13,-100,5,-84);
      poly(c,'#e39a37',0,-83,17,-92,34,-95,14,-86);
      c.restore();
    }
    dot(c,'#fff0ad',0,-87,6);c.restore();
  }
  const bg=surface(W,H);
  landscape(bg);
  // Sprays are individual meshes of twigs with a cached brush for the needles.
  const brushes=[];
  const tones=[['#031e28','#062f32','#0e4a46','#1e675b'],['#063734','#075244','#0b7557','#1fa475'],['#0d4e4d','#0b7257','#109368','#4bbd94']];
  for(let i=0;i<12;i++){
    const c=surface(144,94),cols=tones[i%3];
    poly(c,cols[0],1,44,62,22,136,46,90,67,7,54);
    for(let j=0;j<130;j++){
      const t=rand(),x=5+t*107,y=47+sin(t*4)*4+(rand()-.5)*12;
      const d=j%2?1:-1,sz=(1-t*.64)*(18+rand()*27);
      poly(c,cols[j<65?j%2:1+round(rand()*2)],x,y,x+sz*(1.05+t*.33),y+d*sz*.9,x+8,y+d*2);
    }
    if(i>=6){
      for(let j=0;j<12;j++){
        const x=10+j*9,y=33+sin(j*.65)*4+rand()*6,r=14-j*.67;
        dot(c,'#6597c6',x,y+2,r*1.5,r);
        dot(c,j%3?'#c2dff9':'#a9ccee',x,y-2,r*1.36,r);
        dot(c,'#ebf7ff',x,y-5,r,r*.65);
      }
    }
    brushes.push(c.canvas);
  }
  const layers=[];
  function add(x,y,z,u,v,w,k,brush){
    layers.push({x,y,z,u,v,w,k,brush});
  }
  for(let row=0;row<14;row++){
    const h=133+row*41.4, radius=(h-78)*.51,n=8+row;
    for(let j=0;j<n;j++){
      const a=turn*(j+rand()*.3)/n+row*1.84,r=radius*(.9+rand()*.17);
      const y=h+rand()*17,bend=rand()*.21-.1;
      const ice=rand()<.66;
      const len=32+r*.155;
      for(let i=0;i<9;i++){
        const t=.12+i*.099,aa=a+bend*t;
        const x=sin(aa)*r*t,z=cos(aa)*r*t;
        const yy=y+r*(.32*t-.20*t*t)-22*(1-t);
        for(let d=-1;d<=1;d++){
          const az=aa+d*(.87+rand()*.38)*(1.2-t*.5);
          const size=len*(.66+rand()*.38)*(1.14-.38*t);
          const rise=size*(.28+rand()*.28-.22*t);
          const variant=round(rand())*3+(ice&&d!==0&&t>.46&&rand()<.68?6:0);
          add(x,yy,z,x+sin(az)*size,yy+rise,z+cos(az)*size,size,variant);
        }
      }
    }
  }
  const bulbs=surface(72,72);
  light(bulbs,36,36,36,'#ffad30');light(bulbs,36,36,14,'#ffdb68');
  dot(bulbs,'#fff8bc',36,36,3.7);
  const ruby=['#ba1b38','#760e2c','#f04850'],teal=['#147782','#064054','#34a6ae'];
  let viewWidth=canvas.clientWidth||700;
  const points=branches.map((el,id)=>{
    const row=id%6,y=[216,305,388,471,554,637][row];
    const a=Math.floor(id/6)*PI/4+[-.12,-.44,.34,-.16,-.42,.24][row];
    return {el,id,a,y,r:(y-100)*.54+24};
  });
  let rotation=.12, target=rotation, frame=0, drag=null,lit=!!miniature;
  function draw(){
    const c=ctx, sa=sin(rotation),ca=cos(rotation);
    c.setTransform(canvas.width/W,0,0,canvas.height/H,0,0);
    c.drawImage(bg.canvas,0,0);
    rect(c,'#3b2628',478,589,44,163);
    poly(c,'#052931',500,97,791,712,500,745,207,712);
    for(const p of layers)p.depth=((p.z+p.w)*ca-(p.x+p.u)*sa)*.5;
    layers.sort((a,b)=>a.depth-b.depth);
    const scale=canvas.width/W,sy=canvas.height/H;
    for(const p of layers){
      const z=p.z*ca-p.x*sa,z2=p.w*ca-p.u*sa;
      const f=focus/(focus-z),g=focus/(focus-z2);
      const x=(p.x*ca+p.z*sa)*f,y=(p.y-415)*f;
      const dx=(p.u*ca+p.w*sa)*g-x,dy=(p.v-415)*g-y;
      const length=max(1,hypot(dx,dy)),width=(.83*p.k*f)/length;
      const shade=dy/length<.14||x>135||x<-170?2:dx<0?1:0;
      c.setTransform(scale*dx/127,sy*dy/127,-scale*dy*width/113,sy*dx*width/113,scale*(500+x),sy*(415+y));
      c.drawImage(brushes[p.brush+shade],-2,-47);
    }
    c.setTransform(scale,0,0,sy,0,0);
    const lights=[];
    c.strokeStyle='#ffce6ac2';c.lineWidth=1.65;c.beginPath();
    let front=false,last=0;
    for(let j=0;j<=720;j++){
      const t=j/720,a=rotation+t*turn*5.65,y=146+508*t+8*cos(a*3-rotation*3);
      const r=17+(y-100)*.495,z=r*cos(a),f=focus/(focus-z);
      const x=500+r*sin(a)*f,v=415+(y-415)*f+z*.065;
      if(z<0){front=false;continue}
      if(!front){c.moveTo(x,v);front=true}else c.lineTo(x,v);
      if(j-last>=(12-10*t)){lights.push([x,v,f]);last=j}
    }
    c.stroke();
    for(const [x,y,f] of lights)c.drawImage(bulbs.canvas,x-36*f,y-36*f,72*f,72*f);
    star(c,500,92,39,lit);
    gift(c,183,774,104,ruby);gift(c,270,797,74,teal);gift(c,115,803,52,teal);
    gift(c,815,780,93,teal);gift(c,746,802,66,ruby);gift(c,894,786,52,ruby);
    const seen=[];
    for(const p of points){
      const a=p.a+rotation,f=focus/(focus-p.r*cos(a)),x=500+sin(a)*p.r*f,y=415+(p.y-415)*f;
      const b=p.el,visible=cos(a)>(Number(b.dataset.count)>0 ? .25 : .52);
      p.x=x;p.v=y;p.front=cos(a);
      b.hidden=!visible;
      if(!visible)continue;
      seen.push(p);
      b.style.left=x/W*100+'%';b.style.top=y/H*100+'%';
      b.style.setProperty('--depth',(.78+.24*cos(a)).toFixed(3));
      b.style.zIndex=String(round(6*cos(a)));
    }
    // On small screens some projected hooks share the same touch area.
    // Keep the nearer one. The others become selectable when the tree turns.
    const gap=1000*min(46,max(24,viewWidth*.056))/viewWidth;
    const shown=[];
    for(const p of seen.sort((a,b)=>b.front-a.front)){
      if(shown.some(q=>hypot(q.x-p.x,q.v-p.v)<gap))p.el.hidden=true;
      else shown.push(p);
    }
  }
  canvas.width=miniature?500:1200;canvas.height=miniature?435:1044;
  draw();
  if(miniature)return;
  const area=canvas.parentElement,reduce=matchMedia('(prefers-reduced-motion: reduce)');
  if(typeof ResizeObserver!=='undefined'){
    new ResizeObserver(()=>{
      if(canvas.clientWidth&&viewWidth!==canvas.clientWidth){viewWidth=canvas.clientWidth;queue()}
    }).observe(canvas);
  }
  function step(){
    frame=0;
    const delta=target-rotation;
    const stop=reduce.matches||abs(delta)<.003;
    rotation=stop||drag?target:rotation+delta*.26;
    draw();
    if(!drag&&!stop)queue();
    else if(!drag)picked();
  }
  function queue(){if(!frame)frame=requestAnimationFrame(step)}
  function spin(d){target+=d;queue()}
  document.getElementById('left').onclick=()=>spin(-PI/4);
  document.getElementById('right').onclick=()=>spin(PI/4);
  area.addEventListener('keydown',e=>{
    if(['ArrowLeft','ArrowRight'].includes(e.key)){
      e.preventDefault();spin(e.key==='ArrowLeft'?-PI/4:PI/4);
      if(e.target.closest('#branches button'))canvas.focus({preventScroll:true});
    }
  });
  area.addEventListener('pointerdown',e=>{
    if(!e.isPrimary||e.button!==0||e.target.closest('#left,#right'))return;
    target=rotation;
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,from:rotation,moved:false};
  });
  area.addEventListener('pointermove',e=>{
    if(drag?.id!==e.pointerId)return;
    const dx=e.clientX-drag.x;
    if(!drag.moved){
      if(abs(dx)<6||abs(dx)<abs(e.clientY-drag.y))return;
      drag.moved=true;area.setPointerCapture(e.pointerId);
      area.classList.add('dragging');
    }
    target=drag.from+dx*4.6/area.clientWidth;
    queue();
  });
  function end(e){
    if(drag?.id!==e.pointerId)return;
    if(e.type==='lostpointercapture'&&e.target!==area)return;
    const moved=drag.moved;
    drag=null;
    area.classList.remove('dragging');
    if(moved)queue();
  }
  for(const ev of ['pointerup','pointercancel','lostpointercapture','pointerleave'])area.addEventListener(ev,end);
  return {
    update(on){lit=on;draw()},
    moving(){return !!drag?.moved||abs(target-rotation)>.003}
  };
}
