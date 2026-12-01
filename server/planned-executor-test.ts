import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { executeMechanicalPlan, snapshotPlannedFiles, validateProposal, type PlanRunDeps } from "./extensions/planned-executor.js";
const root=await fs.mkdtemp(path.join(os.tmpdir(),"pi-planned-executor-"));
const file=path.join(root,"example.txt");
try {
  await fs.writeFile(file,"antes\n", "utf8");
  const steps=[{path:"example.txt",spec:"Trocar antes por depois",kind:"mechanical" as const}];
  const plan={goal:"Teste",invariants:["Não modificar outros arquivos"],steps,checks:["node --version"]};
  const snapshots=await snapshotPlannedFiles(root,steps);
  assert.throws(()=>validateProposal('{"files":[{"path":"../outside","edits":[{"oldText":"antes","newText":"depois"}]}]}',snapshots));
  assert.throws(()=>validateProposal('{"files":[{"path":"example.txt","edits":[{"oldText":"não existe","newText":"novo"}]}]}',snapshots));
  assert.throws(()=>validateProposal('{"files":[]}',snapshots));
  await fs.writeFile(path.join(root,"second.txt"),"outra\n");
  const two = await snapshotPlannedFiles(root,[...steps,{path:"second.txt",spec:"Alterar outro",kind:"mechanical"}]);
  assert.throws(()=>validateProposal(JSON.stringify({files:[{path:"example.txt",edits:[{oldText:"antes",newText:"depois"}]}]}),two));
  await fs.link(file,path.join(root,"hardlink.txt"));
  await assert.rejects(()=>snapshotPlannedFiles(root,[{...steps[0],path:"hardlink.txt"}]));
  await fs.unlink(path.join(root,"hardlink.txt"));
  await assert.rejects(()=>snapshotPlannedFiles(root,[{...steps[0],path:"../outside"}]));
  await assert.rejects(()=>snapshotPlannedFiles(root,[{...steps[0],kind:"judgment"}]));
  let checks=0; let edits=0;
  const deps:PlanRunDeps={root,propose:async()=>JSON.stringify({files:[{path:"example.txt",edits:[{oldText:"antes",newText:"depois"}]}]}),tool:async(name,args)=>{
    if(name==="edit") { edits++; const v=args as {edits:{oldText:string;newText:string}[]}; const content=await fs.readFile(file,"utf8");await fs.writeFile(file,content.replace(v.edits[0].oldText,v.edits[0].newText));return {isError:false,result:{content:[{type:"text",text:"alterado"}],details:{diff:"-antes\n+depois"}}}; }
    checks++;return {isError:false,result:{content:[{type:"text",text:"passou"}]}};
  }};
  const success=await executeMechanicalPlan(plan,deps);assert.equal(success.ok,true);assert.match(success.report,/Diff/);assert.equal(await fs.readFile(file,"utf8"),"depois\n");assert.equal(edits,1);assert.equal(checks,1);
  await fs.writeFile(file,"antes\n"); checks=0;
  const blocked=await executeMechanicalPlan(plan,{...deps,tool:async()=>({isError:true,result:{content:[{type:"text",text:"bloqueado"}]}})});assert.equal(blocked.ok,false);assert.match(blocked.report,/bloqueada/);assert.equal(await fs.readFile(file,"utf8"),"antes\n");assert.equal(checks,0);
  const stale=await assert.rejects(()=>executeMechanicalPlan(plan,{...deps,propose:async()=>{await fs.writeFile(file,"externo\n");return JSON.stringify({files:[{path:"example.txt",edits:[{oldText:"antes",newText:"depois"}]}]});}}));
  await fs.writeFile(file,"antes\n");
  const failed=await executeMechanicalPlan(plan,{...deps,tool:async(name,args)=>{if(name==="edit")return deps.tool(name,args);return {isError:true,result:{content:[{type:"text",text:"falha"}]}}}});assert.equal(failed.ok,false);assert.match(failed.report,/Gate falhou/);
  console.log("[PASS] Escopo, validação da proposta, permissões, arquivo alterado e gate de testes");
} finally {await fs.rm(root,{recursive:true,force:true});}
