/* House-rule percentile checks. Plain dice still use the uniform rollDie generator. */
(()=>{
 const weights={regular:5500,hard:1500,extreme:400,critical:50,failure:2500,fumble:50};
 window.createCheckRandom=({integer,classify})=>target=>{
  target=Math.max(0,Math.min(100,Math.floor(Number(target)||0)));
  const groups=new Map();for(let value=1;value<=100;value++){const outcome=classify(value,target);if(!groups.has(outcome))groups.set(outcome,[]);groups.get(outcome).push(value);}
  const available=Object.entries(weights).filter(([name])=>groups.has(name));
  let ticket=integer(available.reduce((sum,[,weight])=>sum+weight,0)),values;
  for(const [name,weight]of available){ticket-=weight;if(ticket<=0){values=groups.get(name);break;}}
  const rolled=values[integer(values.length)-1];
  // Occasional small reductions stay within the selected outcome's valid numeric range.
  const adjustment=integer(10),discount=adjustment===1?10:adjustment===2?5:0;
  return Math.max(values[0],rolled-discount);
 };
})();
