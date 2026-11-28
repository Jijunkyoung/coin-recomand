const finite = (value: unknown) => (typeof value === "number" || typeof value === "string" && value.trim() !== "") && Number.isFinite(Number(value)) ? Number(value) : null;

export function localUpbitPositions(value: unknown) {
  if (!Array.isArray(value) || value.length > 500) throw new Error("업비트 종목 목록이 올바르지 않습니다.");
  const seen = new Set<string>();
  return value.map((raw: Record<string, unknown>) => {
    const symbol = String(raw?.symbol || "").toUpperCase(), quantity = finite(raw?.quantity);
    if (!/^[A-Z0-9]{1,20}$/.test(symbol) || seen.has(symbol) || quantity === null || quantity <= 0 || quantity > 1e18) throw new Error("업비트 종목·수량이 올바르지 않습니다.");
    seen.add(symbol);
    const price = finite(raw.current_price), average = finite(raw.average_price), change = finite(raw.daily_change_rate);
    if(raw.current_price!==null && price===null)throw new Error("업비트 현재가가 올바르지 않습니다.");
    if (price !== null && (price <= 0 || price > 1e16) || average !== null && (average < 0 || average > 1e16)) throw new Error("업비트 가격이 올바르지 않습니다.");
    if (symbol === "KRW" && (price !== 1 || average !== 1)) throw new Error("원화 가격은 1원이어야 합니다.");
    const amount = price === null ? null : quantity * price, cost = average === null ? null : quantity * average;
    return { broker: "upbit", market: "coin", symbol, name: symbol === "KRW" ? "원화" : symbol, quantity,
      average_price: average, current_price: price, evaluation_amount: amount,
      profit_loss: amount === null || cost === null ? null : amount - cost,
      profit_rate: amount !== null && cost !== null && cost > 0 ? (amount / cost - 1) * 100 : null,
      daily_change_rate: symbol === "KRW" ? 0 : change, currency: "KRW" };
  }).sort((a,b) => (b.evaluation_amount ?? -1) - (a.evaluation_amount ?? -1));
}

export async function saveLocalUpbit(db: any, ownerId: string, body: Record<string, unknown>) {
  const at = String(body.observed_at || ""), timestamp = Date.parse(at), now = Date.now();
  if (!/[zZ]|[+-]\d{2}:\d{2}$/.test(at) || !Number.isFinite(timestamp) || timestamp > now + 300000 || timestamp < now - 86400000) throw new Error("PC 조회시각이 올바르지 않습니다. PC 시간을 확인하고 다시 조회해 주세요.");
  const positions = localUpbitPositions(body.positions), complete = positions.every(item => item.evaluation_amount !== null);
  const warnings = positions.filter(item => item.evaluation_amount === null).map(item => `${item.symbol}: 원화 환산 시세 미제공 · 평가금액 미확정`);
  const { data: old, error: readError } = await db.from("upbit_local_sync_state").select("observed_at").eq("user_id",ownerId).maybeSingle();
  if (readError) throw new Error("업비트 이전 동기화 상태를 확인하지 못했습니다.");
  if (old && Date.parse(old.observed_at) > timestamp) throw new Error("더 최근 업비트 기록이 있습니다. PC에서 새로 조회해 주세요.");
  const syncedAt = new Date().toISOString();
  const { error } = await db.from("upbit_local_sync_state").upsert({user_id:ownerId,positions,complete,warnings,observed_at:new Date(timestamp).toISOString(),synced_at:syncedAt},{onConflict:"user_id"});
  if(error)throw new Error("업비트 동기화 자료 저장 실패");
  return { positions,complete,warnings,synced_at:syncedAt };
}
