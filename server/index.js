import express from "express";
import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";
import { z } from "zod";
import { planRun, executeApproved } from "./engine.js";
import { callPreviewTool } from "./mcp-client.js";
import { toolSchemas } from "./tools.js";
import { fileURLToPath } from "node:url";

const app = express();
app.use(express.json({limit:"32kb"}));
const memory = new Map();
let collection;
if (process.env.MONGODB_URI) {
  const mongo = await new MongoClient(process.env.MONGODB_URI).connect();
  collection = mongo.db("agentflow").collection("runs");
  await collection.createIndex({id:1},{unique:true});
}
const save = async run => collection ? collection.replaceOne({id:run.id},run,{upsert:true}) : memory.set(run.id,run);
const get = async id => collection ? collection.findOne({id},{projection:{_id:0}}) : memory.get(id);
async function claim(id) {
  if(collection) return collection.findOneAndUpdate({id,status:"pending"},{$set:{status:"running"}},{returnDocument:"after",projection:{_id:0}});
  const run=memory.get(id);
  if(!run || run.status!=="pending") return null;
  const claimed={...run,status:"running"}; memory.set(id,claimed); return claimed;
}
let model=null;
if(process.env.OPENAI_API_KEY) {
  const { ChatOpenAI }=await import("@langchain/openai");
  model=new ChatOpenAI({model:process.env.LLM_MODEL||"gpt-4o-mini",temperature:0,timeout:30000});
}
const input=z.object({instruction:z.string().min(1).max(4000),allowed:z.array(z.enum(["draft_email","draft_event","summarize_text"])).min(1).max(3)});
const route=fn=>(req,res,next)=>Promise.resolve(fn(req,res)).catch(next);
app.get("/api/tools",(req,res)=>res.json(Object.keys(toolSchemas)));
app.get("/api/runs",route(async(req,res)=>res.json(collection?await collection.find({},{projection:{_id:0}}).sort({createdAt:-1}).limit(30).toArray():[...memory.values()].reverse().slice(0,30))));
app.post("/api/runs",route(async(req,res)=>{
  const {instruction,allowed}=input.parse(req.body);
  const plan=await planRun(instruction,allowed,model);
  const run={id:randomUUID(),instruction,allowed,plan,status:"pending",createdAt:new Date().toISOString()};
  await save(run);res.status(201).json(run);
}));
app.post("/api/runs/:id/approve",route(async(req,res)=>{
  if(req.body?.confirm!==true) return res.status(400).json({error:"Confirmation required"});
  const run=await claim(req.params.id);
  if(!run) return res.status(409).json({error:"Run missing or not pending"});
  try {
    run.results=await executeApproved({...run,status:"approved"},callPreviewTool);
    run.status="completed";
  } catch { run.status="failed";run.error="Preview execution failed"; }
  await save(run);res.json(run);
}));
app.use(express.static(fileURLToPath(new URL("../dist/",import.meta.url))));
app.use((err,req,res,next)=>{
  if(err instanceof z.ZodError) return res.status(400).json({error:"Invalid input"});
  res.status(400).json({error:"Unable to process request; check model and tool configuration"});
});
app.listen(Number(process.env.PORT||3001),"127.0.0.1",()=>console.log("AgentFlow local API listening"));
