// Starter watchlists by market. Any Yahoo Finance symbol can be added from the UI search.
export const PRESETS = [
  { id: 'ph', name: 'Philippines (PSEi)', flag: '🇵🇭', symbols: ['SM.PS', 'BDO.PS', 'ICT.PS', 'SMPH.PS', 'ALI.PS', 'BPI.PS', 'AC.PS', 'MER.PS', 'JFC.PS', 'TEL.PS', 'URC.PS', 'MBT.PS', 'GLO.PS', 'CNVRG.PS', 'SCC.PS', 'AEV.PS', 'GTCAP.PS', 'MONDE.PS', 'ACEN.PS', 'JGS.PS', 'SMC.PS', 'DMC.PS', 'AGI.PS', 'CBC.PS', 'LTG.PS', 'EMI.PS', 'BLOOM.PS', 'PGOLD.PS', 'CNPF.PS', 'AREIT.PS'] },
  { id: 'us', name: 'US Mega Caps', flag: '🇺🇸', symbols: ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA', 'AVGO', 'JPM', 'AMD', 'NFLX', 'COST'] },
  { id: 'indices', name: 'World Indices', flag: '🌐', symbols: ['^GSPC', '^IXIC', '^DJI', '^FTSE', '^GDAXI', '^N225', '^HSI', '^NSEI', '^AXJO', '^GSPTSE', '^STOXX50E', '^KS11'] },
  { id: 'uk', name: 'London (LSE)', flag: '🇬🇧', symbols: ['SHEL.L', 'AZN.L', 'HSBA.L', 'ULVR.L', 'BP.L', 'RIO.L', 'GSK.L', 'BARC.L', 'LLOY.L', 'VOD.L'] },
  { id: 'de', name: 'Germany (XETRA)', flag: '🇩🇪', symbols: ['SAP.DE', 'SIE.DE', 'ALV.DE', 'DTE.DE', 'MBG.DE', 'BMW.DE', 'BAS.DE', 'ADS.DE', 'IFX.DE', 'DBK.DE'] },
  { id: 'jp', name: 'Japan (TSE)', flag: '🇯🇵', symbols: ['7203.T', '6758.T', '9984.T', '8306.T', '6861.T', '9432.T', '7974.T', '8035.T', '6501.T', '4063.T'] },
  { id: 'hk', name: 'Hong Kong (HKEX)', flag: '🇭🇰', symbols: ['0700.HK', '9988.HK', '3690.HK', '1299.HK', '0005.HK', '0939.HK', '1810.HK', '0941.HK', '2318.HK', '1211.HK'] },
  { id: 'in', name: 'India (NSE)', flag: '🇮🇳', symbols: ['RELIANCE.NS', 'TCS.NS', 'HDFCBANK.NS', 'INFY.NS', 'ICICIBANK.NS', 'BHARTIARTL.NS', 'SBIN.NS', 'ITC.NS', 'LT.NS', 'TATAMOTORS.NS'] },
  { id: 'ca', name: 'Canada (TSX)', flag: '🇨🇦', symbols: ['RY.TO', 'TD.TO', 'SHOP.TO', 'ENB.TO', 'CNR.TO', 'BMO.TO', 'CP.TO', 'BN.TO', 'SU.TO', 'ATD.TO'] },
  { id: 'au', name: 'Australia (ASX)', flag: '🇦🇺', symbols: ['BHP.AX', 'CBA.AX', 'CSL.AX', 'NAB.AX', 'WBC.AX', 'ANZ.AX', 'WES.AX', 'MQG.AX', 'FMG.AX', 'RIO.AX'] },
  { id: 'crypto', name: 'Crypto (24/7)', flag: '₿', symbols: ['BTC-USD', 'ETH-USD', 'SOL-USD', 'XRP-USD', 'BNB-USD', 'DOGE-USD', 'ADA-USD', 'AVAX-USD'] },
  { id: 'fx', name: 'Forex & Commodities', flag: '💱', symbols: ['EURUSD=X', 'GBPUSD=X', 'USDJPY=X', 'AUDUSD=X', 'USDPHP=X', 'GC=F', 'SI=F', 'CL=F', 'NG=F', 'HG=F'] },
];
