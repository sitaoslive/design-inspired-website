import {chromium} from "playwright";
import {createServer} from "node:http";
import {readFile,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
const dir=process.argv[2];
if(!dir)throw new Error("Specify fixture directory");
const html='<!doctype html><html><body><input id="files" type="file" multiple><button id="export">Export</button><p id="status">Ready</p><script type="module" src="/bundle.js"></script></body></html>';
const server=createServer(async(req,res)=>{
 if(req.url==="/bundle.js"){res.setHeader("Content-Type","text/javascript");res.end(await readFile(join(dir,"bundle.js")));return;}
 if(req.url==="/"){res.setHeader("Content-Type","text/html");res.end(html);return;}
 res.statusCode=404;res.end();
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const browser=await chromium.launch({headless:true,args:["--autoplay-policy=no-user-gesture-required"]});
try{
 const page=await browser.newPage({acceptDownloads:true});
 const errors=[];page.on("pageerror",err=>errors.push(err.message));
 await page.goto("http://127.0.0.1:"+server.address().port);
 await page.locator("#files").setInputFiles([join(dir,"red.webm"),join(dir,"blue.webm")]);
 await page.locator("#export").click();
 await page.waitForFunction(()=>{const s=document.querySelector("#status")?.textContent??"";return s==="Export complete."||s.startsWith("ERROR:");},{},{timeout:60000});
 const status=await page.locator("#status").textContent();
 if(status!=="Export complete.")throw new Error(status);
 const download=page.waitForEvent("download");
 await page.locator("#output").click();
 const output=join(dir,"export.webm");
 await (await download).saveAs(output);
 if(errors.length)throw new Error(errors.join("; "));
 const info=JSON.parse(execFileSync("ffprobe",["-v","error","-show_streams","-of","json",output],{encoding:"utf8"}));
 const video=info.streams.find(s=>s.codec_type==="video");
 if(video?.width!==1280||video?.height!==720||!info.streams.some(s=>s.codec_type==="audio"))throw new Error("Incorrect output stream structure");
 const pixels=execFileSync("ffmpeg",["-v","error","-i",output,"-vf","scale=1:1","-an","-pix_fmt","rgb24","-f","rawvideo","-"],{maxBuffer:1024*1024});
 let red=0,blue=0,firstRed=-1,firstBlue=-1;
 for(let i=0;i+2<pixels.length;i+=3){if(pixels[i]>150&&pixels[i+2]<80){red++;if(firstRed<0)firstRed=i;}if(pixels[i+2]>150&&pixels[i]<80){blue++;if(firstBlue<0)firstBlue=i;}}
 if(red<10||blue<10||firstRed>=firstBlue)throw new Error("Both clips were not encoded in storyboard order");
 console.log("Cinema browser export smoke passed: "+red+" red frames, "+blue+" blue frames, 1280x720 with audio stream.");
}finally{await browser.close();server.close();}
