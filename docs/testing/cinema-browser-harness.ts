import {assembleCinemaClips,supportedAssemblyMime} from "../../src/lib/cinema-assembly";
const status=document.querySelector<HTMLParagraphElement>("#status")!;
const input=document.querySelector<HTMLInputElement>("#files")!;
const button=document.querySelector<HTMLButtonElement>("#export")!;
button.addEventListener("click",()=>{
 void (async()=>{
  button.disabled=true;
  try{
   if(!supportedAssemblyMime())throw new Error("Chromium recorder unavailable");
   const files=Array.from(input.files??[]);
   const controller=new AbortController();
   const result=await assembleCinemaClips(files,"16:9",controller.signal,p=>{status.textContent=p;});
   const link=document.createElement("a");link.id="output";link.download="export.webm";link.href=URL.createObjectURL(result);link.textContent="Save export";document.body.append(link);
   status.textContent="Export complete.";
  }catch(e){status.textContent="ERROR: "+(e instanceof Error?e.message:String(e));}
  finally{button.disabled=false;}
 })();
});
