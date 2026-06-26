import React,{useEffect,useState} from "react";
import {createRoot} from "react-dom/client";
import {configureStore,createSlice} from "@reduxjs/toolkit";
import {Provider,useSelector,useDispatch} from "react-redux";
import "./style.css";

const slice=createSlice({name:"runs",initialState:[],reducers:{
  loaded:(state,action)=>action.payload,
  upsert:(state,action)=>[action.payload,...state.filter(r=>r.id!==action.payload.id)]
}});
const store=configureStore({reducer:{runs:slice.reducer}});
async function api(path,body){
  const r=await fetch("/api/"+path,body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{});
  const data=await r.json();if(!r.ok)throw Error(data.error||"Request failed");return data;
}
function App(){
  const runs=useSelector(s=>s.runs),dispatch=useDispatch();
  const [instruction,setInstruction]=useState(""),[allowed,setAllowed]=useState(["summarize_text"]),[busy,setBusy]=useState(false),[error,setError]=useState("");
  useEffect(()=>{api("runs").then(r=>dispatch(slice.actions.loaded(r))).catch(e=>setError(e.message));},[dispatch]);
  async function request(fn){
    setBusy(true);setError("");
    try{dispatch(slice.actions.upsert(await fn()));}catch(e){setError(e.message);}finally{setBusy(false);}
  }
  return <main><header><p className="eyebrow">LOCAL AUTOMATION LAB</p><h1>AgentFlow</h1><p>Plan tool calls. Inspect the arguments. Approve previews.</p></header>
  <form onSubmit={e=>{e.preventDefault();request(()=>api("runs",{instruction,allowed}));}}>
    <label htmlFor="instruction">Natural-language task</label><textarea id="instruction" required maxLength={4000} value={instruction} onChange={e=>setInstruction(e.target.value)} placeholder="Summarize this sample text..."/>
    <fieldset><legend>Allowed tools</legend>{["summarize_text","draft_email","draft_event"].map(t=><label key={t}><input type="checkbox" checked={allowed.includes(t)} onChange={e=>setAllowed(e.target.checked?[...allowed,t]:allowed.filter(x=>x!==t))}/>{t}</label>)}</fieldset>
    <button disabled={busy||!allowed.length}>Generate plan</button>
  </form>{error&&<p role="alert">{error}</p>}
  <h2>Run history</h2>{!runs.length&&<p>No runs yet.</p>}
  {runs.map(r=><article key={r.id}><strong>{r.status}</strong><p>{r.instruction}</p><pre>{JSON.stringify(r.plan,null,2)}</pre>
  {r.status==="pending"&&<button disabled={busy} onClick={()=>request(()=>api("runs/"+r.id+"/approve",{confirm:true}))}>Approve preview</button>}
  {r.results&&<pre>{JSON.stringify(r.results,null,2)}</pre>}{r.error&&<p>{r.error}</p>}</article>)}
  </main>;
}
createRoot(document.getElementById("root")).render(<Provider store={store}><App/></Provider>);
