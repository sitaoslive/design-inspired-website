import {createServerFn} from "@tanstack/react-start";
import {z} from "zod";
import {getReferenceVisionAvailability,setReferenceCreativeUsage,analyzeReferenceImage} from "./reference-vision.server";
export const getReferenceVisionAvailabilityFn=createServerFn({method:"GET"}).handler(()=>getReferenceVisionAvailability());
export const analyzeReferenceImageFn=createServerFn({method:"POST"}).inputValidator(d=>z.object({referenceId:z.string().uuid()}).parse(d)).handler(({data})=>analyzeReferenceImage(data.referenceId));
export const setReferenceCreativeUsageFn=createServerFn({method:"POST"}).inputValidator(d=>z.object({referenceId:z.string().uuid(),enabled:z.boolean()}).parse(d)).handler(({data})=>setReferenceCreativeUsage(data.referenceId,data.enabled));
