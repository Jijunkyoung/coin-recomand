import { loadUpbitAssets } from "./upbit-assets.ts";

type Asset = Record<string, any>;
type Connection = { configured: boolean; ok: boolean; source?: string; synced_at?: string | null };
const kstDate = (value = new Date()) => new Date(value.getTime() + 9 * 3600000).toISOString().slice(0, 10);
let fxCache: { rate: number; date: string; source: string; cached: number } | null = null;
export async function exchangeRate() {
  if (fxCache && Date.now() - fxCache.cached < 30 * 60 * 1000) return fxCache;
  const response = await fetch("https://api.frankfurter.dev/v2/rate/USD/KRW", { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error("달러 환율을 조회하지 못했습니다.");
  const data = await response.json(), rate = Number(data.rate);
  if (data.base !== "USD" || data.quote !== "KRW" || !Number.isFinite(rate) || rate <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(data.date) || data.date > kstDate()) throw new Error("달러 환율 응답이 올바르지 않습니다.");
  fxCache = { rate, date: data.date, source: "https://api.frankfurter.dev/v2/rate/USD/KRW", cached: Date.now() };
  return fxCache;
}

// Runs only after the caller has authenticated the owner or the existing local sync key.
export async function captureAssetHistory(supabase: any, userId: string, stocks: Asset[], connections: Record<string, Connection>, stockWarnings: string[] = [], options: {preserveStocks?:boolean;attempt?:number} = {}): Promise<Asset[]> {
  const capturedAt = new Date().toISOString(), date = kstDate(), warnings = [...stockWarnings];
  const { data: previous, error: previousError } = await supabase.from("asset_portfolio_daily_snapshots").select("snapshot_date,captured_at,positions,fx_rate,fx_date,fx_source,complete,warnings").eq("user_id", userId).order("snapshot_date", { ascending: false }).limit(1).maybeSingle();
  if (previousError) throw new Error(`자산기록 읽기 실패: ${previousError.message}`);
  const prior = Array.isArray(previous?.positions) ? previous.positions : [];
  let complete = stockWarnings.length === 0;
  let positions = stocks.map(item => ({ ...item, source_captured_at: connections[item.broker]?.synced_at || capturedAt }));
  if(options.preserveStocks){
    positions=prior.filter((item:Asset)=>item.broker!=="upbit");
    warnings.push(...(previous?.warnings||[]).filter((text:string)=>!text.startsWith("업비트")));
    const stockConfigured=Boolean(Deno.env.get("KIS_APP_KEY")||Deno.env.get("TOSS_LOCAL_SYNC_KEY")||Deno.env.get("TOSSINVEST_CLIENT_ID"));
    complete=Boolean(previous)||!stockConfigured;
    if(previous?.complete===false && (!(previous.warnings||[]).length || previous.warnings.some((text:string)=>!text.startsWith("업비트"))))complete=false;
    if(!complete)warnings.push("주식 기록 미조회: 주식 동기화 후 통합 총액을 확인해 주세요.");
    if(previous?.snapshot_date && previous.snapshot_date!==date && positions.length)warnings.push("주식: 이전 날짜 기록 사용");
    if(positions.some((item:Asset)=>item.evaluation_amount==null))complete=false;
  }
  for (const [broker, connection] of Object.entries(connections)) {
    if (!connection.configured) continue;
    if (!connection.ok) {
      const saved = prior.filter((item: Asset) => item.broker === broker);
      positions.push(...saved);
      warnings.push(`${broker}: ${saved.length ? "이전 조회자료 사용" : "계좌자료 누락"}`);
      if (!saved.length) complete = false;
    }
    if (connection.ok && connection.synced_at && kstDate(new Date(connection.synced_at)) !== date) warnings.push(`${broker}: 이전 날짜 조회자료 사용`);
  }
  try {
    const coins = await loadUpbitAssets(supabase,userId);
    if (coins.configured) {
      positions.push(...coins.positions.map(item => ({ ...item, source_captured_at: coins.observed_at||capturedAt })));
      warnings.push(...(coins.warnings||[]).map(text=>`업비트: ${text}`));
      if(coins.complete===false)complete=false;
      if(coins.observed_at && kstDate(new Date(coins.observed_at))!==date)warnings.push("업비트: 이전 날짜 PC 조회자료 사용");
    }
    else warnings.push("업비트 미연결: 코인 미포함");
  } catch (error) {
    const saved = prior.filter((item: Asset) => item.broker === "upbit");
    positions.push(...saved);
    warnings.push(`업비트: ${error instanceof Error ? error.message : "조회 실패"}${saved.length ? " / 이전 조회자료 사용" : " / 계좌자료 누락"}`);
    if (!saved.length) complete = false;
  }
  positions = [...new Map(positions.map(item => [`${item.broker}:${item.market}:${item.symbol}`, item])).values()];
  let fx = null;
  try { fx = await exchangeRate(); } catch {
    if (previous?.fx_rate > 0 && previous.fx_date && Date.parse(`${date}T00:00:00Z`) - Date.parse(`${previous.fx_date}T00:00:00Z`) <= 7 * 86400000) {
      fx = { rate: previous.fx_rate, date: previous.fx_date, source: previous.fx_source };
      warnings.push("환율 조회 실패: 이전 환율 사용");
    } else warnings.push("환율 누락: 미국주식 원화 환산 불가");
  }
  const amount = (market: string) => positions.filter(item => item.market === market).reduce((sum, item) => sum + Number(item.evaluation_amount || 0), 0);
  const totals = { kr: amount("kr"), us: amount("us"), coin: amount("coin") };
  const writeAt=new Date(Math.max(Date.now(),Date.parse(previous?.captured_at||"") + 1||0)).toISOString();
  const snapshot = { user_id: userId, snapshot_date: date, captured_at: writeAt, positions, totals, fx_rate: fx?.rate || null, fx_date: fx?.date || null, fx_source: fx?.source || null, complete, warnings:[...new Set(warnings)] };
  // Optimistic concurrency prevents a simultaneous stock upload and coin upload
  // from replacing one another's freshly recorded positions.
  const existing=previous?.snapshot_date===date;
  const saved=existing
    ? await supabase.from("asset_portfolio_daily_snapshots").update(snapshot).eq("user_id",userId).eq("snapshot_date",date).eq("captured_at",previous.captured_at).select("snapshot_date").maybeSingle()
    : await supabase.from("asset_portfolio_daily_snapshots").insert(snapshot).select("snapshot_date").maybeSingle();
  const saveError=saved.error;
  if((!saveError&&!saved.data)||saveError?.code==="23505"){
    if((options.attempt||0)>=3)throw new Error("동시 동기화로 자산기록 저장이 지연됐습니다. 새로고침해 주세요.");
    return await captureAssetHistory(supabase,userId,stocks,connections,stockWarnings,{...options,attempt:(options.attempt||0)+1});
  }
  if (saveError) throw new Error(`일별 자산기록 저장 실패: ${saveError.message}`);
  const { data: history, error: historyError } = await supabase.from("asset_portfolio_daily_snapshots").select("snapshot_date,captured_at,positions,totals,fx_rate,fx_date,fx_source,complete,warnings").eq("user_id", userId).order("snapshot_date", { ascending: false }).limit(366);
  if (historyError) throw new Error(`자산기록 조회 실패: ${historyError.message}`);
  return (history || []).reverse();
}
