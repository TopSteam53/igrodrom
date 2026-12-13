// Cylindrical model, orthographic projection. Render only when the camera moves.
function pine(branches){
  const canvas=document.getElementById('pine'), ctx=canvas.getContext('2d');
  const {sin,cos,PI}=Math;
  let angle=0,seed=321,frame=0;
  const rand=()=> (seed=seed*16807%2147483647)/2147483647;
  const sprite=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
  const sky=sprite(1000,1000),bg=sky.getContext('2d');
  bg.scale(2,2);
  const g=bg.createLinearGradient(0,0,0,500);
  ['#040e37','#154891','#7baff2','#bee4ff'].forEach((c,i)=>g.addColorStop(i/3,c));
  bg.fillStyle=g;bg.fillRect(0,0,500,500);
  for(let i=0;i<850;i++){
    bg.fillStyle='rgba(240,252,255,'+rand()+')';
    bg.beginPath();bg.arc(rand()*500,rand()*310,.3+rand()**6*1.3,0,7);bg.fill();
  }
  function poly(c,fill,...v){c.beginPath();for(let i=0;i<v.length;i+=2)c.lineTo(v[i],v[i+1]);c.closePath();c.fillStyle=fill;c.fill()}
  for(let x=-35;x<600;x+=54){
    const y=87+rand()*105;
    poly(bg,'#203c7c',x-135,320,x,y,x+165,320);
    poly(bg,'#557ebe',x,y,x+165,320,x+39,310);
    poly(bg,'#b5defe',x-50,y+81,x,y,x+59,y+79,x+10,y+33,x+18,y+62,x-6,y+28);
  }
  for(let i=0;i<180;i++){
    const x=rand()*500,y=254+rand()*174,h=25+rand()*107;
    for(let j=0;j<5;j++){
      const w=h*(j+2)*.031,t=y-h+j*h*.16;
      poly(bg,y>325?'#0a2444':'#193565',x-w,t+h*.38,x,t,x+w,t+h*.38);
      poly(bg,'#91bce9',x-w,t+h*.38,x,t,x+w*.6,t+h*.26,x,t+h*.16);
    }
  }
  for(let i=0;i<12;i++){
    const x=rand()*500,y=335+rand()*79;
    bg.fillStyle='#472536';bg.fillRect(x-21,y,42,26);
    poly(bg,'#c6defa',x-29,y+2,x,y-23,x+29,y+2);
    poly(bg,'#4f2832',x-18,y+2,x,y-14,x+18,y+2);
    bg.shadowBlur=14;bg.shadowColor='orange';bg.fillStyle='#ffce60';
    for(let n=-1;n<=1;n++)bg.fillRect(x+n*12-3,y+6,6,10);
    bg.shadowBlur=0;
  }
  bg.fillStyle='#aecdf3';bg.beginPath();bg.ellipse(250,517,465,109,0,0,7);bg.fill();
  bg.fillStyle='#4c6c99';bg.beginPath();bg.ellipse(250,443,176,23,0,0,7);bg.fill();
  const sprays=Array.from({length:12},(_,k)=>{
    const s=sprite(330,155),c=s.getContext('2d');
    for(let j=0;j<68;j++){
      const x=165+(rand()-.5)*227,y=15+rand()*66+Math.abs(x-165)*.16;
      const hue=137+rand()*35;
      for(let i=0;i<46;i++){
        const v=rand(),dx=(rand()-.5)*46;
        const snow=j>59 && k%3!==1;
        c.strokeStyle=snow?'hsl(207,80%,'+(65+rand()*34)+'%)':'hsl('+hue+',73%,'+(7+rand()*19+j*.09)+'%)';
        c.lineWidth=1+rand()*2;c.beginPath();c.moveTo(x,y+v*36);c.lineTo(x+dx,y+v*36+rand()*22);c.stroke();
      }
    }
    return s;
  });
  const points=[];
  for(let row=0;row<17;row++){
    const n=12+row*2;
    for(let j=0;j<n;j++)points.push({a:(j+row*.38)*2*PI/n,r:10+row*10+rand()*12,y:51+row*22+rand()*11,w:47+row*5,s:sprays[Math.floor(rand()*12)]});
  }
  const lamp=sprite(80,80),l=lamp.getContext('2d'),gl=l.createRadialGradient(40,40,0,40,40,40);
  ['#fff','#fffca4','#ffb2239a','#ff850000'].forEach((color,i)=>gl.addColorStop([0,.13,.25,1][i],color));
  l.fillStyle=gl;l.fillRect(0,0,80,80);
  const nodes=branches.map((b,i)=>{
    const y=[107,170,218,266,321,378][i%6];
    return {b,y,r:y*.51,a:Math.floor(i/6)*PI/4+[-.12,-.44,.34,-.16,-.42,.24][i%6]};
  });
  function draw(){
    frame=0;
    ctx.setTransform(2,0,0,2,0,0);ctx.drawImage(sky,0,0,500,500);
    poly(ctx,'#00342f',250,40,51,414,250,450,450,414);
    for(const p of points)p.z=p.r*cos(p.a+angle);
    points.sort((a,b)=>a.z-b.z);
    for(const p of points){
      const x=250+p.r*sin(p.a+angle);
      ctx.drawImage(p.s,x-p.w/2,p.y-20+p.z*.09,p.w,p.w*.54);
    }
    ctx.beginPath();ctx.strokeStyle='#ffda6e';ctx.lineWidth=1;
    const lights=[];
    for(let i=0;i<1300;i++){
      const t=i/1300,y=64+t*343,r=y*.53,a=angle+t*PI*12,z=cos(a),x=250+r*sin(a),v=y+z*r*.12;
      if(z<.04)ctx.moveTo(x,v);
      else {ctx.lineTo(x,v);if(i%Math.round(24-18*t)===0)lights.push([x,v])}
    }
    ctx.stroke();
    for(const [x,y] of lights)ctx.drawImage(lamp,x-14,y-14,28,28);
    for(const [x,y,w,color] of [[66,420,53,'#a31c36'],[128,442,37,'#086878'],[422,430,55,'#b02136'],[365,445,42,'#076075']]){
      ctx.fillStyle=color;ctx.fillRect(x-w/2,y-w*.46,w,w*.9);
      ctx.fillStyle='#efb95a';ctx.fillRect(x-4,y-w*.46,8,w*.9);ctx.fillRect(x-w/2,y-w*.29,w,5);
      ctx.strokeStyle='#ffe496';ctx.lineWidth=3;
      for(const d of [-1,1]){ctx.beginPath();ctx.ellipse(x+d*8,y-w*.46-4,10,4,d*.55,0,7);ctx.stroke()}
    }
    for(const {b,y,r,a} of nodes){
      const z=cos(angle+a);
      b.hidden=z<.24 || (!b.children.length && z<.78);
      b.style.left=50+r*sin(angle+a)/5+'%';b.style.top=(y+r*z*.09)/5+'%';
      b.style.zIndex=Math.round(z*10);
    }
  }
  function turn(d){angle+=d;if(!frame)frame=requestAnimationFrame(draw)}
  let last=null;
  canvas.onpointerdown=e=>{last=e.clientX;canvas.setPointerCapture(e.pointerId)};
  canvas.onpointermove=e=>{if(last!==null){turn((e.clientX-last)*5/canvas.clientWidth);last=e.clientX}};
  canvas.onlostpointercapture=()=>last=null;
  document.getElementById('left').onclick=()=>turn(-PI/4);
  document.getElementById('right').onclick=()=>turn(PI/4);
  draw();
}
