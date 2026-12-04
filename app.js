"use strict";
const $=selector=>document.querySelector(selector);
const files=[];
const allowed=/\.(png|jpe?g|webp|bmp|gif|avif)$/i;
let busy=false;
let cropTarget=null;

function status(message){$("#status").textContent=message}
function cropSide(file){return Math.min(file.width,file.height)}
function batchPlan(list,mode,value){
  let smallest=null;
  if(mode!=="original"){
    for(const file of list)if(!smallest||cropSide(file)<cropSide(smallest))smallest=file;
  }
  if(mode==="custom"){
    const target=Number(value);
    if(!/^\d+$/.test(value)||!Number.isSafeInteger(target)||target<1||target>7745){
      return {mode,smallest,side:null,problem:"请输入 1 至 7745 像素之间的整数。"};
    }
    const small=list.filter(file=>cropSide(file)<target);
    return {mode,smallest,side:target,problem:small.length
      ?"有 "+small.length+" 张小于指定尺寸，未放大。可改为 "+cropSide(smallest)+" 或移除小图。"
      :""};
  }
  return {mode,smallest,side:smallest?cropSide(smallest):null,problem:""};
}
function plannedSide(file,plan){return plan.side??cropSide(file)}
function currentPlan(){return batchPlan(files,$("#sizeMode").value,$("#customSize").value)}
function resultMatches(file,plan){return !plan.problem&&!!file.result&&file.result.width===plannedSide(file,plan)}
function reconcileResults(plan){
  if(plan.problem)return;
  for(const file of files)if(file.result&&!resultMatches(file,plan))clearResult(file);
}
function updateControls(plan=currentPlan()){
  $("#sizeMode").disabled=busy;
  $("#customSizeControls").hidden=plan.mode!=="custom";
  $("#customSize").disabled=busy;
  const label=$("#sizeSummary");
  const eligible=files.filter(f=>cropSide(f)>plan.side).length;
  label.classList.toggle("size-warning",!!plan.problem);
  label.textContent=plan.mode==="custom"
    ?(plan.side?"指定输出 "+plan.side+" × "+plan.side+" · ":"")+(plan.problem||
      (files.length?eligible+" 张缩小，不放大。":"添加图片后按此尺寸导出。"))
    :!files.length?"添加图片后显示本批输出尺寸。":plan.smallest
    ?"本批统一为 "+plan.side+" × "+plan.side+" · 最小图："+plan.smallest.name+
      " · "+eligible+" 张缩小，不放大。"
    :"每张保留各自可裁成的最大正方形尺寸，不放大。";
  const ready=files.filter(file=>resultMatches(file,plan)).length;
  const waiting=files.length-ready;
  $("#choose").disabled=busy;
  $("#folderBtn").disabled=busy;
  $("#process").disabled=busy||!waiting||!!plan.problem;
  $("#resetBatch").disabled=busy||!files.some(f=>f.result||f.error||f.position!==50||f.fit||f.patches.length);
  $("#download").disabled=busy||!ready;
  $("#download").textContent=ready?"下载结果 ZIP（"+ready+" 张）":"下载结果 ZIP";
  $("#clear").disabled=busy||!files.length;
  $("#count").textContent=files.length?"已添加 "+files.length+" 张 · 已裁剪 "+ready+" 张":"还没有添加图片";
  $("#downloadHint").textContent=busy?"正在处理，请稍候":plan.problem?"调整尺寸或移除过小图片后即可处理。":!files.length?"添加图片并裁剪后即可下载":waiting?(ready?"可下载已完成的 "+ready+" 张；另有 "+waiting+" 张待处理或失败":"还有 "+waiting+" 张图片待裁剪"):"";
}
async function add(blob,name){
  const bitmap=await createImageBitmap(blob);
  const width=bitmap.width,height=bitmap.height;
  bitmap.close();
  if(width*height>60000000)throw Error("图片尺寸过大");
  files.push({
    blob,
    name:name.split(/[\\/]/).pop(),
    width,
    height,
    position:50,
    fit:false,
    patches:[],
    result:null,
    error:null,
    resultUrl:null,
    url:URL.createObjectURL(blob),
    showOriginal:false
  });
}
function clearResult(file){
  file.result=null;
  file.error=null;
  if(file.resultUrl)URL.revokeObjectURL(file.resultUrl);
  file.resultUrl=null;
  file.showOriginal=false;
}
function dispose(file){
  clearResult(file);
  if(file.url)URL.revokeObjectURL(file.url);
}
async function ingest(list){
  if(busy)return;
  busy=true;updateControls();
  const errors=[];let added=0;
  for(const file of list){
    try{
      if(/\.zip$/i.test(file.name)){
        const zip=await JSZip.loadAsync(file);
        const entries=Object.values(zip.files).filter(entry=>!entry.dir&&allowed.test(entry.name)&&!entry.name.startsWith("__MACOSX/"));
        if(entries.length>1000)throw Error("压缩包内图片超过 1000 张");
        for(const entry of entries){await add(await entry.async("blob"),entry.name);added++}
      }else if((file.type&&file.type.startsWith("image/"))||allowed.test(file.name)){
        await add(file,file.name);added++;
      }
    }catch(error){errors.push(file.name+"："+error.message)}
  }
  busy=false;render();
  status(errors.length?"部分文件未添加："+errors.join("；"):added?"已添加 "+added+" 张图片。":"没有找到可用图片。");
}
function cropObjectPosition(file){
  return file.width>file.height?file.position+"% 50%":"50% "+file.position+"%";
}
function render(){
  const plan=currentPlan();reconcileResults(plan);
  const grid=$("#grid");grid.replaceChildren();
  for(const file of files){
    const card=document.createElement("div");card.className="item";
    const image=document.createElement("img");
    const ready=resultMatches(file,plan);
    image.src=ready&&file.resultUrl&&!file.showOriginal?file.resultUrl:file.url;
    image.alt=file.name+(file.showOriginal?" 原图":" 裁剪预览");
    image.style.objectPosition=cropObjectPosition(file);
    if(file.showOriginal||(file.fit&&!ready)){image.style.objectFit="contain";image.style.background="#fff"}
    const trigger=document.createElement("button");trigger.className="preview-trigger";
    trigger.setAttribute("aria-label","放大查看 "+file.name);trigger.onclick=()=>openViewer(file);trigger.append(image);
    const name=document.createElement("div");name.className="name";name.title=file.name;name.textContent=file.name;
    const meta=document.createElement("div");meta.className="meta";
    meta.textContent=file.error?"未成功 · "+file.error:ready
      ?"1:1 · "+file.result.width+" × "+file.result.height+" JPG"
      :file.width+" × "+file.height+(plan.mode==="custom"&&!plan.side?" · 请设置边长":
        plan.mode==="custom"&&cropSide(file)<plan.side?" · 小于目标，不放大":
        " → "+plannedSide(file,plan)+" × "+plannedSide(file,plan));
    const actions=document.createElement("div");actions.className="item-actions";
    const adjust=document.createElement("button");adjust.textContent="调整";
    adjust.setAttribute("aria-label","调整 "+file.name);adjust.disabled=busy;
    adjust.onclick=()=>openCropDialog(file);actions.append(adjust);
    const remove=document.createElement("button");remove.className="remove";remove.textContent="移除";
    remove.setAttribute("aria-label","移除 "+file.name);remove.disabled=busy;
    remove.onclick=()=>{const index=files.indexOf(file);if(index>=0)files.splice(index,1);dispose(file);render();status("")};
    actions.append(remove);
    card.append(trigger,name,meta,actions);grid.append(card);
  }
  updateControls(plan);
}
function canvasBlob(canvas){return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error("JPG 导出失败")),"image/jpeg",0.95))}
async function isJpeg(blob){
  const head=new Uint8Array(await blob.slice(0,3).arrayBuffer());
  return head[0]===255&&head[1]===216&&head[2]===255;
}
async function processOne(file,target){
  if(target===file.width&&target===file.height&&!file.patches.length&&await isJpeg(file.blob)){
    return {blob:file.blob,width:target,height:target};
  }
  const bitmap=await createImageBitmap(file.blob);
  const width=bitmap.width,height=bitmap.height;
  try{
    if(width*height>60000000)throw Error("图片尺寸过大");
    const side=Math.min(width,height);
    if(target>side)throw Error("目标尺寸不可大于可裁方尺寸");
    const canvas=document.createElement("canvas");canvas.width=canvas.height=target;
    const ctx=canvas.getContext("2d");
    ctx.imageSmoothingQuality="high";
    drawOutput(ctx,bitmap,width,height,target,file);
    return {blob:await canvasBlob(canvas),width:target,height:target};
  }finally{bitmap.close()}
}

let viewerFile=null,viewerOriginal=false;
function updateViewer(){
  if(!viewerFile)return;
  const resultUrl=resultMatches(viewerFile,currentPlan())?viewerFile.resultUrl:null;
  $("#viewerTitle").textContent=viewerFile.name+(viewerOriginal?" · 原图":" · 裁剪结果");
  $("#viewerImage").src=viewerOriginal||!resultUrl?viewerFile.url:resultUrl;
  $("#viewerImage").alt=viewerFile.name+(viewerOriginal?" 原图":" 裁剪结果");
  $("#viewerToggle").hidden=!resultUrl;
  $("#viewerToggle").textContent=viewerOriginal?"查看结果":"查看原图";
}
function openViewer(file){
  viewerFile=file;viewerOriginal=file.showOriginal||!file.resultUrl||!resultMatches(file,currentPlan());updateViewer();$("#viewer").showModal();
}
$("#viewerToggle").onclick=()=>{viewerOriginal=!viewerOriginal;updateViewer()};
$("#viewerClose").onclick=()=>$("#viewer").close();
$("#viewer").onclick=event=>{if(event.target===$("#viewer"))$("#viewer").close()};
$("#viewer").onclose=()=>{viewerFile=null;$("#viewerImage").removeAttribute("src")};

let brushHover=null,brushAnchor=null,brushSizing=false;
let zoomFactor=1,toolBeforePan="move";
let draft=null,editImage=null,drag=null,editTool="move",sampleReturn="patch",history=[];
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const copyEdit=e=>({position:e.position,fit:!!e.fit,patches:[...(e.patches||[])]});
function offsetFor(w,h,p){const side=Math.min(w,h);return {side,x:Math.round((w-side)*p/100),y:Math.round((h-side)*p/100)}}
function fillPatches(ctx,patches,w,h,x=0,y=0){
  for(const p of patches){
    ctx.fillStyle=p.color;
    if(p.kind!=="brush"){
      ctx.fillRect(x+p.x*w,y+p.y*h,p.w*w,p.h*h);continue;
    }
    const points=p.points,first=points[0],diam=p.size*w;
    ctx.beginPath();
    if(points.length===1){
      ctx.arc(x+first.x*w,y+first.y*h,diam/2,0,2*Math.PI);ctx.fill();continue;
    }
    ctx.lineWidth=diam;ctx.lineCap="round";ctx.lineJoin="round";ctx.strokeStyle=p.color;
    ctx.moveTo(x+first.x*w,y+first.y*h);
    for(let k=1;k<points.length;k++)ctx.lineTo(x+points[k].x*w,y+points[k].y*h);
    ctx.stroke();
  }
}
function outputLayout(w,h,target,edit){
  if(edit.fit){
    const ratio=target/Math.max(w,h);
    return {sx:0,sy:0,sw:w,sh:h,x:(target-w*ratio)/2,y:(target-h*ratio)/2,w:w*ratio,h:h*ratio};
  }
  const {side,x,y}=offsetFor(w,h,edit.position);
  return {sx:x,sy:y,sw:side,sh:side,x:0,y:0,w:target,h:target};
}
function drawOutput(ctx,img,w,h,target,edit){
  ctx.fillStyle="#fff";ctx.fillRect(0,0,target,target);
  const l=outputLayout(w,h,target,edit);
  ctx.drawImage(img,l.sx,l.sy,l.sw,l.sh,l.x,l.y,l.w,l.h);
  const ratio=l.w/l.sw;
  fillPatches(ctx,edit.patches||[],w*ratio,h*ratio,l.x-l.sx*ratio,l.y-l.sy*ratio);
}
function remember(){
  history.push(copyEdit(draft));if(history.length>80)history.shift();
}
function visibleStage(){
  const stage=$("#editStage"),r=stage.getBoundingClientRect();
  return {left:r.left+stage.clientLeft,top:r.top+stage.clientTop,width:stage.clientWidth,height:stage.clientHeight,
    right:r.left+stage.clientLeft+stage.clientWidth,bottom:r.top+stage.clientTop+stage.clientHeight};
}
function layoutZoom(keepCenter){
  if(!editImage||!cropTarget)return;
  const stage=$("#editStage"),c=$("#editCanvas"),r=c.getBoundingClientRect(),v=visibleStage();
  const cx=keepCenter&&r.width?clamp((v.left+v.width/2-r.left)/r.width,0,1):.5;
  const cy=keepCenter&&r.height?clamp((v.top+v.height/2-r.top)/r.height,0,1):.5;
  const {width,height}=cropTarget;
  const maxW=Math.max(56,Math.floor(stage.getBoundingClientRect().width)-42);
  const maxH=Math.max(56,Math.floor(innerHeight*(innerWidth<=650?.32:.49))-34);
  const fit=Math.min(maxW/width,maxH/height,1);
  const cssW=Math.max(1,Math.round(width*fit*zoomFactor)),cssH=Math.max(1,Math.round(height*fit*zoomFactor));
  const ratio=Math.min(1,Math.min(2200,Math.max(1000,Math.ceil(Math.max(cssW,cssH)*(devicePixelRatio||1))))/Math.max(width,height));
  c.width=Math.max(1,Math.round(width*ratio));c.height=Math.max(1,Math.round(height*ratio));
  c.style.width=cssW+"px";c.style.height=cssH+"px";
  stage.style.height=Math.round(height*fit)+27+"px";
  const after=c.getBoundingClientRect(),view=visibleStage();
  stage.scrollLeft+=after.left+cx*after.width-view.left-view.width/2;
  stage.scrollTop+=after.top+cy*after.height-view.top-view.height/2;
  brushHover=null;showEdit();
}
function showEdit(){
  if(!draft||!editImage)return;
  const c=$("#editCanvas"),a=c.getContext("2d"),w=c.width,h=c.height;
  a.fillStyle="#fff";a.fillRect(0,0,w,h);
  const editing=drag?.stroke?{...draft,patches:[...draft.patches,drag.stroke]}:draft;
  a.drawImage(editImage,0,0,w,h);fillPatches(a,editing.patches,w,h);
  if(!draft.fit&&cropTarget.width!==cropTarget.height){
    const o=offsetFor(cropTarget.width,cropTarget.height,draft.position);
    const x=o.x/cropTarget.width*w,y=o.y/cropTarget.height*h,sw=o.side/cropTarget.width*w,sh=o.side/cropTarget.height*h;
    if(editTool==="move"){
      a.fillStyle="rgba(0,0,0,.43)";
      a.fillRect(0,0,x,h);a.fillRect(x+sw,0,w-x-sw,h);a.fillRect(x,0,sw,y);a.fillRect(x,y+sh,sw,h-y-sh);
    }
    a.strokeStyle="#2862ec";a.lineWidth=Math.max(1.4,Math.max(w,h)/350);a.setLineDash([8,5]);a.strokeRect(x,y,sw,sh);a.setLineDash([]);
  }
  if(drag&&editTool==="patch"){
    const p=rectangle(drag.start,drag.now);
    a.lineCap="butt";a.lineJoin="miter";a.strokeStyle="#f97316";a.lineWidth=Math.max(1.8,Math.max(w,h)/350);a.setLineDash([6,4]);a.strokeRect(p.x*w,p.y*h,p.w*w,p.h*h);a.setLineDash([]);
  }
  const c2=$("#editOutput"),b=c2.getContext("2d");
  b.imageSmoothingQuality="high";
  drawOutput(b,editImage,cropTarget.width,cropTarget.height,c2.width,editing);
  $("#cropPosition").value=String(draft.position);
  $("#moveControls").hidden=draft.fit||cropTarget.width===cropTarget.height;
  $("#editFit").value=draft.fit?"fit":"crop";
  $("#editUndo").disabled=!history.length;
  $("#editPatchCount").textContent="已填色 "+draft.patches.length+" 处";
  $("#editMove").setAttribute("aria-pressed",String(editTool==="move"));
  $("#editPatch").setAttribute("aria-pressed",String(editTool==="patch"));
  $("#editBrush").setAttribute("aria-pressed",String(editTool==="brush"));
  $("#brushControls").hidden=editTool!=="brush";
  $("#brushSizeText").textContent=$("#editBrushSize").value+" px";
  $("#editSample").setAttribute("aria-pressed",String(editTool==="sample"));
  c.style.cursor=editTool==="brush"?"none":editTool==="move"?"move":editTool==="pan"?"grab":"crosshair";
  $("#editPan").disabled=zoomFactor===1;
  $("#editPan").setAttribute("aria-pressed",String(editTool==="pan"));
  $("#editStage").dataset.tool=editTool;
  updateBrushCursor();
  $("#cropHelp").textContent=editTool==="pan"?"按住拖动查看放大后的其他位置；平移不会编辑图片。":editTool==="sample"?"点击原图上一块干净的背景来吸取底色。":
    editTool==="patch"?"可以从原图外侧的浅蓝空白起拖，角落也能选到；只给图内区域填色。":
    editTool==="brush"?"在左侧原图按住拖动，用选定的底色涂抹；细一点可避开镜腿和文字。":
    draft.fit?"完整保留：不裁图，空余位置填白。":"在左侧原图上拖蓝框，或用滑块调整裁剪位置。";
}
function overImage(x,y,r){return r.width>0&&r.height>0&&x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom}
function updateBrushCursor(){
  const ring=$("#brushCursor");
  if(editTool!=="brush"||!editImage||!cropTarget||drag?.pan||!$("#cropDialog").open){
    ring.hidden=true;return;
  }
  const r=$("#editCanvas").getBoundingClientRect();
  if(!r.width||!r.height){ring.hidden=true;return}
  let x,y;
  const diameter=Number($("#editBrushSize").value)*r.width/cropTarget.width;
  if(brushSizing){
    const anchor=brushAnchor||{x:.5,y:.5};
    const v=visibleStage(),left=Math.max(r.left,v.left),right=Math.min(r.right,v.right),top=Math.max(r.top,v.top),bottom=Math.min(r.bottom,v.bottom);
    if(right<=left||bottom<=top){ring.hidden=true;return}
    const insetX=Math.min((right-left)/2,diameter/2+3),insetY=Math.min((bottom-top)/2,diameter/2+3);
    x=clamp(r.left+anchor.x*r.width,left+insetX,right-insetX);
    y=clamp(r.top+anchor.y*r.height,top+insetY,bottom-insetY);
  }else if(brushHover&&overImage(brushHover.x,brushHover.y,r)&&overImage(brushHover.x,brushHover.y,visibleStage())){
    ({x,y}=brushHover);
  }else{ring.hidden=true;return}
  ring.style.width=ring.style.height=diameter+"px";
  ring.style.left=x+"px";ring.style.top=y+"px";
  ring.dataset.sizing=String(brushSizing);
  ring.hidden=false;
}
function followBrush(ev){
  brushHover=ev.pointerType==="touch"?null:{x:ev.clientX,y:ev.clientY};
  if(editTool==="brush"&&brushHover){
    const r=$("#editCanvas").getBoundingClientRect();
    if(overImage(brushHover.x,brushHover.y,r)){
      brushAnchor={x:(brushHover.x-r.left)/r.width,y:(brushHover.y-r.top)/r.height};
    }
  }
  updateBrushCursor();
}
function point(ev){
  const r=$("#editCanvas").getBoundingClientRect();
  const v=visibleStage();
  const x=clamp(ev.clientX,v.left,v.right),y=clamp(ev.clientY,v.top,v.bottom);
  return {x:clamp((x-r.left)/r.width,0,1),y:clamp((y-r.top)/r.height,0,1)};
}
function rectangle(a,b){return {x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y)}}
function movePoint(p){
  const {width:w,height:h}=cropTarget,side=Math.min(w,h),wide=w>h;
  const travel=(wide?w-side:h-side);
  if(travel>0)draft.position=clamp(drag.old.position+((wide?p.x-drag.start.x:p.y-drag.start.y)*(wide?w:h)/travel)*100,0,100);
}
async function openCropDialog(file){
  if(busy)return;
  cropTarget=file;draft=copyEdit(file);history=[];drag=null;editTool="move";editImage=null;brushAnchor=null;brushSizing=false;zoomFactor=1;toolBeforePan="move";
  $("#editZoom").value="1";$("#editPan").disabled=true;
  $("#editTitle").textContent="调整图片 · "+file.name;
  $("#editColor").value="#ffffff";$("#editBrushSize").value="18";$("#cropHelp").textContent="正在读取图片…";$("#cropDone").disabled=true;
  $("#editCanvas").hidden=true;$("#editOutput").hidden=true;$("#cropDialog").showModal();
  const image=new Image();image.src=file.url;
  try{await image.decode()}catch{if(cropTarget===file)$("#cropHelp").textContent="原图无法预览，请关闭后重试。";return}
  if(cropTarget!==file||!$("#cropDialog").open)return;
  editImage=image;
  const c=$("#editCanvas");
  c.hidden=false;$("#editOutput").hidden=false;$("#cropDone").disabled=false;layoutZoom(false);
}
$("#editMove").onclick=()=>{editTool="move";showEdit()};
$("#editPatch").onclick=()=>{editTool="patch";showEdit()};
$("#editBrush").onclick=()=>{editTool="brush";showEdit()};
const brushSize=$("#editBrushSize");
function showSizePreview(){brushSizing=true;updateBrushCursor()}
brushSize.onfocus=showSizePreview;
brushSize.onpointerdown=showSizePreview;
brushSize.oninput=()=>{brushSizing=true;showEdit()};
brushSize.onblur=()=>{brushSizing=false;updateBrushCursor()};
$("#cropDialog").onscroll=updateBrushCursor;
window.addEventListener("resize",()=>{if(editImage&&!drag)layoutZoom(true);else updateBrushCursor()});
$("#editStage").onscroll=updateBrushCursor;
$("#editZoom").onchange=()=>{
  if(!editImage||drag)return;
  zoomFactor=Number($("#editZoom").value);
  if(zoomFactor===1&&editTool==="pan")editTool=toolBeforePan;
  layoutZoom(true);
};
$("#editPan").onclick=()=>{
  if(!editImage||zoomFactor===1||drag)return;
  if(editTool==="pan")editTool=toolBeforePan;
  else{toolBeforePan=editTool==="sample"?sampleReturn:editTool;editTool="pan"}
  showEdit();
};
$("#editSample").onclick=()=>{if(editTool!=="sample")sampleReturn=editTool==="brush"?"brush":"patch";editTool="sample";showEdit()};
$("#editFit").onchange=()=>{if(!editImage)return;remember();draft.fit=$("#editFit").value==="fit";showEdit()};
$("#editUndo").onclick=()=>{if(history.length){draft=history.pop();showEdit()}};
$("#editReset").onclick=()=>{if(!editImage)return;remember();draft={position:50,fit:false,patches:[]};showEdit()};
$("#editCenter").onclick=()=>{if(!editImage)return;remember();draft.position=50;showEdit()};
$("#cropPosition").oninput=()=>{if(!editImage)return;draft.position=Number($("#cropPosition").value);showEdit()};
$("#cropPosition").onpointerdown=()=>{if(editImage)remember()};
$("#cropPosition").onkeydown=ev=>{if(editImage&&["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Home","End","PageUp","PageDown"].includes(ev.key))remember()};
const editCanvas=$("#editCanvas");
const editStage=$("#editStage");
editCanvas.onpointerenter=ev=>{brushSizing=false;followBrush(ev)};
editCanvas.onpointerleave=()=>{brushHover=null;updateBrushCursor()};
editStage.onpointerdown=ev=>{
  if(!editImage||!ev.isPrimary||drag)return;
  const middle=ev.button===1;
  if(middle){
    ev.preventDefault();
    if(zoomFactor===1)return;
  }else if(ev.button!==0)return;
  if(editTool==="pan"||middle){
    if(middle){editStage.classList.add("middle-panning");brushSizing=false}
    drag={pan:true,id:ev.pointerId,x:ev.clientX,y:ev.clientY,left:editStage.scrollLeft,top:editStage.scrollTop};
    editStage.setPointerCapture(ev.pointerId);updateBrushCursor();return;
  }
  if(editTool!=="patch"&&!overImage(ev.clientX,ev.clientY,editCanvas.getBoundingClientRect()))return;
  if(editTool==="brush"){brushSizing=false;followBrush(ev)}
  const p=point(ev);
  if(editTool==="sample"){
    const cell=document.createElement("canvas");cell.width=cell.height=1;
    const ctx=cell.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,1,1);
    ctx.drawImage(editImage,Math.min(cropTarget.width-1,Math.floor(p.x*cropTarget.width)),
      Math.min(cropTarget.height-1,Math.floor(p.y*cropTarget.height)),1,1,0,0,1,1);
    const rgb=ctx.getImageData(0,0,1,1).data;
    $("#editColor").value="#"+Array.from(rgb.slice(0,3),v=>v.toString(16).padStart(2,"0")).join("");
    editTool=sampleReturn;showEdit();return;
  }
  if(editTool==="move"&&(draft.fit||cropTarget.width===cropTarget.height))return;
  if(editTool==="brush"&&draft.patches.length>=80)return;
  drag={id:ev.pointerId,start:p,now:p,old:copyEdit(draft)};
  if(editTool==="brush")drag.stroke={kind:"brush",color:$("#editColor").value,
    size:Number($("#editBrushSize").value)/cropTarget.width,points:[p]};
  editStage.setPointerCapture(ev.pointerId);showEdit();
};
editStage.onmousedown=ev=>{if(ev.button===1)ev.preventDefault()};
editStage.onauxclick=ev=>{if(ev.button===1)ev.preventDefault()};
function endPan(){
  drag=null;editStage.classList.remove("middle-panning");updateBrushCursor();
}
editStage.onlostpointercapture=()=>{if(drag?.pan)endPan()};
editStage.onpointermove=ev=>{
  followBrush(ev);
  if(!drag||ev.pointerId!==drag.id)return;
  if(drag.pan){
    editStage.scrollLeft=drag.left+drag.x-ev.clientX;editStage.scrollTop=drag.top+drag.y-ev.clientY;return;
  }
  drag.now=point(ev);
  if(drag.stroke){
    const points=drag.stroke.points,last=points.at(-1),gap=Math.hypot((drag.now.x-last.x)*editCanvas.width,(drag.now.y-last.y)*editCanvas.height);
    if(gap>=.6&&points.length<2400)points.push(drag.now);
  }else if(editTool==="move")movePoint(drag.now);
  showEdit();
};
editStage.onpointerup=ev=>{
  if(!drag||ev.pointerId!==drag.id)return;
  if(drag.pan){endPan();followBrush(ev);return}
  const p=point(ev);
  if(drag.stroke){
    const points=drag.stroke.points,last=points.at(-1);
    if(p.x!==last.x||p.y!==last.y)points.push(p);
    remember();draft.patches.push(drag.stroke);
  }else if(editTool==="patch"){
    const rect=rectangle(drag.start,p);
    if(rect.w*editCanvas.width>=2&&rect.h*editCanvas.height>=2&&draft.patches.length<80){
      remember();draft.patches.push({...rect,color:$("#editColor").value});
    }
  }else if(editTool==="move"){
    movePoint(p);if(drag.old.position!==draft.position)history.push(drag.old);
  }
  drag=null;showEdit();
};
editStage.onpointercancel=()=>{if(drag){if(drag.pan){endPan();return}draft=drag.old;drag=null;showEdit()}};
$("#editCancel").onclick=()=>$("#cropDialog").close();
$("#cropDialog").onclose=()=>{cropTarget=null;draft=null;editImage=null;brushHover=null;brushAnchor=null;brushSizing=false;endPan()};
$("#cropDone").onclick=async()=>{
  if(!cropTarget||!editImage)return;
  const file=cropTarget,next=copyEdit(draft);
  const changed=JSON.stringify(copyEdit(file))!==JSON.stringify(next);
  const rerender=!!file.result;
  $("#cropDialog").close();
  if(!changed)return;
  Object.assign(file,next);clearResult(file);
  if(!rerender||currentPlan().problem){render();status("已应用到 "+file.name+"，设置好输出尺寸后可重新处理。");return}
  busy=true;render();
  try{
    file.result=await processOne(file,plannedSide(file,currentPlan()));
    file.resultUrl=URL.createObjectURL(file.result.blob);
    status("已重新处理 "+file.name+"，其他图片未重做。");
  }catch(error){file.error=error.message;status(file.name+"："+error.message)}
  finally{busy=false;render()}
};

$("#sizeMode").onchange=()=>{if(!busy){render();status("")}};
$("#customSize").oninput=()=>{if(!busy)updateControls()};
$("#customSize").onchange=()=>{if(!busy){render();status("")}};
$("#choose").onclick=()=>$("#files").click();
$("#folderBtn").onclick=()=>$("#folder").click();
for(const input of [$("#files"),$("#folder")]){
  input.onchange=async event=>{await ingest(event.target.files);event.target.value=""};
}
$("#clear").onclick=()=>{
  if(busy)return;
  for(const file of files)dispose(file);
  files.length=0;render();status("");
};
$("#resetBatch").onclick=()=>{
  if(busy||$("#resetBatch").disabled)return;
  if(!window.confirm("恢复本批 "+files.length+" 张图片到初始原图？\n当前裁剪结果、手动选区和涂抹会被清除，已添加的图片不会移除。"))return;
  for(const file of files){
    clearResult(file);file.position=50;file.fit=false;file.patches=[];file.showOriginal=true;
  }
  render();status("已恢复原图，图片仍在列表中。点击“开始 1:1 裁剪”可重新处理。");
};
async function readEntry(entry){
  if(entry.isFile)return [await new Promise((resolve,reject)=>entry.file(resolve,reject))];
  if(!entry.isDirectory)return [];
  const reader=entry.createReader(),all=[];
  while(true){
    const batch=await new Promise((resolve,reject)=>reader.readEntries(resolve,reject));
    if(!batch.length)break;
    for(const child of batch)all.push(...await readEntry(child));
  }
  return all;
}
const drop=$("#drop");
drop.ondragover=event=>{event.preventDefault();drop.classList.add("dragging")};
drop.ondragleave=()=>drop.classList.remove("dragging");
drop.ondrop=async event=>{
  event.preventDefault();drop.classList.remove("dragging");
  try{
    const entries=Array.from(event.dataTransfer.items||[]).map(item=>item.webkitGetAsEntry?.()).filter(Boolean);
    const list=entries.length?(await Promise.all(entries.map(readEntry))).flat():Array.from(event.dataTransfer.files);
    await ingest(list);
  }catch(error){status("读取拖入内容失败，请使用“选择文件夹”： "+error.message)}
};
$("#process").onclick=async()=>{
  if(busy)return;
  const plan=currentPlan();if(plan.problem)return;
  busy=true;render();
  const errors=[];let processed=0;
  for(let index=0;index<files.length;index++){
    const file=files[index];if(file.result)continue;
    status("正在裁剪 "+(index+1)+" / "+files.length+" · "+file.name);
    try{
      file.result=await processOne(file,plannedSide(file,plan));
      file.error=null;file.showOriginal=false;
      file.resultUrl=URL.createObjectURL(file.result.blob);processed++;
    }catch(error){file.error=error.message;errors.push(file.name+"："+error.message)}
    await new Promise(resolve=>setTimeout(resolve,0));
    render();
  }
  busy=false;render();
  status(errors.length?"部分裁剪失败："+errors.join("；"):"完成：裁剪 "+processed+" 张，请检查预览。");
};
$("#download").onclick=async()=>{
  const plan=currentPlan();
  if(busy||plan.problem||!files.some(file=>resultMatches(file,plan)))return;
  busy=true;render();status("正在打包…");
  try{
    const zip=new JSZip(),used=new Set();
    for(const file of files){
      if(!resultMatches(file,plan))continue;
      const base=file.name.replace(/\.[^.]+$/,"")||"image";
      let name=base+".jpg",number=2;
      while(used.has(name.toLowerCase()))name=base+"_"+number++ +".jpg";
      used.add(name.toLowerCase());zip.file(name,file.result.blob);
    }
    const blob=await zip.generateAsync({type:"blob"}),url=URL.createObjectURL(blob),anchor=document.createElement("a");
    anchor.href=url;anchor.download="1比1裁剪结果.zip";anchor.click();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
    status("已生成 ZIP，请在浏览器下载列表中查看。");
  }catch(error){status("打包失败："+error.message)}
  busy=false;render();
};
updateControls();


