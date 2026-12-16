(()=>{
  const bg=document.getElementById('kp-bg-img');
  if(!bg)return;
  let sp=0,tsp=0;
  addEventListener('scroll',()=>{
    const max=Math.max(1,document.documentElement.scrollHeight-innerHeight);
    tsp=Math.min(1,Math.max(0,scrollY/max));
  },{passive:true});
  function loop(){
    sp+=(tsp-sp)*0.05;
    const sc=1.01+sp*0.14;
    const dx=-sp*18;
    const dy=-sp*12;
    bg.style.animation='none';
    bg.style.transform=`translate3d(${dx}px,${dy}px,0) scale(${sc})`;
    requestAnimationFrame(loop);
  }
  loop();
})();
