"use strict";
const $=selector=>document.querySelector(selector);
const files=[];
const allowed=/\.(png|jpe?g|webp|bmp|gif|avif)$/i;
let busy=false;
let cropTarget=null;

function status(message){$("#status").textContent=message}
function cropSide(file){return Math.min(file.width,file.height)}
function batchPlan(list,mode){
  let smallest=null;
  if(mode==="minimum"){
    for(const file of list)if(!smallest||cropSide(file)<cropSide(smallest))smallest=file;
  }
  return {smallest,side:smallest?cropSide(smallest):null};
}
function plannedSide(file,plan){return plan.side??cropSide(file)}
function currentPlan(){return batchPlan(files,$("#sizeMode").value)}
function reconcileResults(plan){
  for(const file of files)if(file.result&&file.result.width!==plannedSide(file,plan))clearResult(file);
}
function updateControls(plan=currentPlan()){
  $("#sizeMode").disabled=busy;
  const label=$("#sizeSummary");
  label.textContent=!files.length?"添加图片后显示本批输出尺寸。":plan.smallest
    ?"本批统一为 "+plan.side+" × "+plan.side+" · 最小图："+plan.smallest.name+
      " · "+files.filter(f=>cropSide(f)>plan.side).length+" 张缩小，不放大。"
    :"每张保留各自可裁成的最大正方形尺寸，不放大。";
  const ready=files.filter(file=>file.result).length;
  const waiting=files.filter(file=>!file.result).length;
  $("#choose").disabled=busy;
  $("#folderBtn").disabled=busy;
  $("#process").disabled=busy||!waiting;
  $("#download").disabled=busy||!ready;
  $("#download").textContent=ready?"下载结果 ZIP（"+ready+" 张）":"下载结果 ZIP";
  $("#clear").disabled=busy||!files.length;
  $("#count").textContent=files.length?"已添加 "+files.length+" 张 · 已裁剪 "+ready+" 张":"还没有添加图片";
  $("#downloadHint").textContent=busy?"正在处理，请稍候":!files.length?"添加图片并裁剪后即可下载":waiting?(ready?"可下载已完成的 "+ready+" 张；另有 "+waiting+" 张待处理或失败":"还有 "+waiting+" 张图片待裁剪"):"";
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
    image.src=file.resultUrl&&!file.showOriginal?file.resultUrl:file.url;
    image.alt=file.name+(file.showOriginal?" 原图":" 裁剪预览");
    image.style.objectPosition=cropObjectPosition(file);
    const trigger=document.createElement("button");trigger.className="preview-trigger";
    trigger.setAttribute("aria-label","放大查看 "+file.name);trigger.onclick=()=>openViewer(file);trigger.append(image);
    const name=document.createElement("div");name.className="name";name.title=file.name;name.textContent=file.name;
    const meta=document.createElement("div");meta.className="meta";
    meta.textContent=file.error?"未成功 · "+file.error:file.result
      ?"1:1 · "+file.result.width+" × "+file.result.height+" JPG"
      :file.width+" × "+file.height+" → "+plannedSide(file,plan)+" × "+plannedSide(file,plan);
    const actions=document.createElement("div");actions.className="item-actions";
    if(file.width!==file.height){
      const adjust=document.createElement("button");adjust.textContent="调整位置";
      adjust.setAttribute("aria-label","调整 "+file.name+" 的裁剪位置");adjust.disabled=busy;
      adjust.onclick=()=>openCropDialog(file);actions.append(adjust);
    }else{
      const exact=document.createElement("span");exact.className="muted";exact.textContent="已是正方形";actions.append(exact);
    }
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
  if(target===file.width&&target===file.height&&await isJpeg(file.blob)){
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
    ctx.fillStyle="#fff";ctx.fillRect(0,0,target,target);
    ctx.imageSmoothingQuality="high";
    const offsetX=Math.round((width-side)*file.position/100);
    const offsetY=Math.round((height-side)*file.position/100);
    ctx.drawImage(bitmap,offsetX,offsetY,side,side,0,0,target,target);
    return {blob:await canvasBlob(canvas),width:target,height:target};
  }finally{bitmap.close()}
}

let viewerFile=null,viewerOriginal=false;
function updateViewer(){
  if(!viewerFile)return;
  $("#viewerTitle").textContent=viewerFile.name+(viewerOriginal?" · 原图":" · 裁剪结果");
  $("#viewerImage").src=viewerOriginal||!viewerFile.resultUrl?viewerFile.url:viewerFile.resultUrl;
  $("#viewerImage").alt=viewerFile.name+(viewerOriginal?" 原图":" 裁剪结果");
  $("#viewerToggle").hidden=!viewerFile.resultUrl;
  $("#viewerToggle").textContent=viewerOriginal?"查看结果":"查看原图";
}
function openViewer(file){
  viewerFile=file;viewerOriginal=file.showOriginal||!file.resultUrl;updateViewer();$("#viewer").showModal();
}
$("#viewerToggle").onclick=()=>{viewerOriginal=!viewerOriginal;updateViewer()};
$("#viewerClose").onclick=()=>$("#viewer").close();
$("#viewer").onclick=event=>{if(event.target===$("#viewer"))$("#viewer").close()};
$("#viewer").onclose=()=>{viewerFile=null;$("#viewerImage").removeAttribute("src")};

function updateCropPreview(){
  if(!cropTarget)return;
  const horizontal=cropTarget.width>cropTarget.height;
  $("#cropHelp").textContent=horizontal?"左右拖动滑块选择保留区域":"上下拖动滑块选择保留区域";
  $("#cropStart").textContent=horizontal?"最左":"最上";
  $("#cropStart").setAttribute("aria-label",horizontal?"移至最左侧":"移至最上方");
  $("#cropEnd").textContent=horizontal?"最右":"最下";
  $("#cropEnd").setAttribute("aria-label",horizontal?"移至最右侧":"移至最下方");
  $("#cropPosition").value=String(cropTarget.position);
  $("#cropPreview").src=cropTarget.url;
  $("#cropPreview").style.objectPosition=cropObjectPosition(cropTarget);
}
function openCropDialog(file){
  cropTarget=file;updateCropPreview();$("#cropDialog").showModal();
}
$("#cropPosition").oninput=()=>{
  if(!cropTarget)return;
  cropTarget.position=Number($("#cropPosition").value);
  clearResult(cropTarget);updateCropPreview();render();
  status("裁剪位置已调整，点击开始 1:1 裁剪。");
};
$("#cropStart").onclick=()=>{$("#cropPosition").value="0";$("#cropPosition").dispatchEvent(new Event("input"))};
$("#cropEnd").onclick=()=>{$("#cropPosition").value="100";$("#cropPosition").dispatchEvent(new Event("input"))};
$("#cropCenter").onclick=()=>{$("#cropPosition").value="50";$("#cropPosition").dispatchEvent(new Event("input"))};
$("#cropDone").onclick=()=>$("#cropDialog").close();

$("#sizeMode").onchange=()=>{if(!busy){render();status("")}};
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
  busy=true;render();
  const plan=currentPlan();
  const errors=[];let processed=0;
  for(let index=0;index<files.length;index++){
    const file=files[index];if(file.result)continue;
    status("正在裁剪 "+(index+1)+" / "+files.length+" · "+file.name);
    try{
      file.result=await processOne(file,plannedSide(file,plan));
      file.error=null;
      file.resultUrl=URL.createObjectURL(file.result.blob);processed++;
    }catch(error){file.error=error.message;errors.push(file.name+"："+error.message)}
    await new Promise(resolve=>setTimeout(resolve,0));
    render();
  }
  busy=false;render();
  status(errors.length?"部分裁剪失败："+errors.join("；"):"完成：裁剪 "+processed+" 张，请检查预览。");
};
$("#download").onclick=async()=>{
  if(busy)return;
  busy=true;render();status("正在打包…");
  try{
    const zip=new JSZip(),used=new Set();
    for(const file of files){
      if(!file.result)continue;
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


