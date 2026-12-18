(() => {
  const requests = new Map();
  const symbolKey = symbol => String(symbol ?? "").trim().toUpperCase().replace(/[/\-]/g, ".");
  function load(market) {
    if (!requests.has(market)) {
      requests.set(market, fetch(`data/stock-themes-${market}.json`, { cache: "no-cache" }).then(response => {
        if (!response.ok) throw new Error("테마 분류 자료를 불러오지 못했습니다.");
        return response.json();
      }).then(catalog => ({
        ...catalog,
        bySymbol: new Map(catalog.symbols.map(row => [symbolKey(row.symbol), row])),
      })).catch(error => {
        requests.delete(market);
        throw error;
      }));
    }
    return requests.get(market);
  }
  window.StockThemeCatalog = { load, symbolKey };
})();
