import {z} from "zod";
export const visualProfileSchema=z.object({width:z.number().int().min(1).max(20000),height:z.number().int().min(1).max(20000),palette:z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).min(1).max(6),brightness:z.number().int().min(0).max(255)});
export type VisualProfile=z.infer<typeof visualProfileSchema>;
/** Quantized pixel statistics, not semantic recognition or a confirmed brand palette. */
export function sampleVisualProfile(pixels:Uint8ClampedArray,width:number,height:number):VisualProfile{
 const counts=new Map<number,{count:number;r:number;g:number;b:number}>();
 let luminance=0,total=0;
 for(let i=0;i+3<pixels.length;i+=4){
  const r=pixels[i]!,g=pixels[i+1]!,b=pixels[i+2]!;
  if(pixels[i+3]!<128)continue;
  const key=(r>>5)*64+(g>>5)*8+(b>>5);
  const c=counts.get(key)??{count:0,r:0,g:0,b:0};
  c.count++;c.r+=r;c.g+=g;c.b+=b;counts.set(key,c);
  luminance+=.2126*r+.7152*g+.0722*b;total++;
 }
 if(!total)throw new Error("Image has no visible pixels");
 const hex=(x:number)=>Math.round(x).toString(16).padStart(2,"0");
 return visualProfileSchema.parse({width,height,brightness:Math.round(luminance/total),palette:[...counts.values()].sort((a,b)=>b.count-a.count).slice(0,6).map(c=>"#"+hex(c.r/c.count)+hex(c.g/c.count)+hex(c.b/c.count))});
}
