import { supabase } from './supabase';
import type { EventMetrics } from './presense';
export type AIResult={summary:string;observations:string[];recommendations:string[];metrics?:EventMetrics[];generatedAt:string};
export type AIDraft={title:string;eventCode:string;venue:string;description:string;start:string;end:string;lateAfterMinutes:number;department:string;course:string;year:number;section:string;required:boolean;checkpointMode:'single'|'in_out'|'multi';warnings:string[]};
export type AIOperation='draft'|'analysis'|'integrity'|'question'|'recap'|'recommendations'|'correction';
export async function askAI<T>(operation:AIOperation, prompt='',eventId?:string):Promise<T>{
 const {data,error}=await supabase.functions.invoke('presense-ai',{body:{operation,prompt,eventId}});
 if(error){let message='AI is not available right now. Attendance is unaffected.';try{const body=await (error as any).context?.json();if(body?.error)message=body.error;}catch{}throw new Error(message);}
 if(data?.error)throw new Error(data.error);
 if(!data)throw new Error('No response received.');
 return data as T;
}
