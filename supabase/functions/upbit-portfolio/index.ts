import { createClient } from "npm:@supabase/supabase-js@2";
import { loadUpbitAssets } from "../_shared/upbit-assets.ts";

const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const env = (name: string) => (Deno.env.get(name) || "").trim();
function adminKey(){
  try{const keys=JSON.parse(env("SUPABASE_SECRET_KEYS")||"{}");const key=String(keys.default||Object.values(keys)[0]||"");if(key)return key;}catch{}
  return env("SUPABASE_SERVICE_ROLE_KEY");
}
Deno.serve(async request=>{
  if(request.method==="OPTIONS")return new Response("ok",{headers:corsHeaders});
  const headers={...corsHeaders,"content-type":"application/json","cache-control":"no-store"};
  try{
    const auth=request.headers.get("Authorization")||"";
    if(!auth.startsWith("Bearer "))return new Response(JSON.stringify({error:"로그인이 필요합니다."}),{status:401,headers});
    const key=adminKey();if(!key)throw new Error("서버 인증값이 설정되지 않았습니다.");
    const db=createClient(env("SUPABASE_URL"),key),{data:{user},error}=await db.auth.getUser(auth.slice(7));
    if(error||!user)return new Response(JSON.stringify({error:"로그인 세션을 확인할 수 없습니다."}),{status:401,headers});
    const ownerId=env("KIS_OWNER_USER_ID"),email=env("KIS_OWNER_EMAIL").toLowerCase();
    if(!(ownerId ? user.id === ownerId :email&&(user.email||"").toLowerCase()===email))return new Response(JSON.stringify({error:"이 회원에는 업비트 계좌가 연결되지 않았습니다."}),{status:403,headers});
    const data=await loadUpbitAssets(db,user.id);
    return new Response(JSON.stringify({...data,setup_required:!data.configured,synced_at:data.synced_at||null,
      total_evaluation:data.complete===false?null:data.positions.reduce((sum,item)=>sum+Number(item.evaluation_amount||0),0)}),{headers});
  }catch(error){return new Response(JSON.stringify({error:error instanceof Error?error.message:"업비트 자산 조회 실패"}),{status:400,headers});}
});
