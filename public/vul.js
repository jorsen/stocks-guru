(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (s) => { const v = parseFloat(String(s ?? '').replace(/[^\d.\-]/g, '')); return Number.isFinite(v) ? v : null; };
  const peso = (v) => (v == null || !Number.isFinite(v) ? '—' : `₱${v.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  const fx = (v, d) => (v == null || !Number.isFinite(v) ? '—' : v.toLocaleString('en-PH', { minimumFractionDigits: d, maximumFractionDigits: d }));
  const pct = (v, d = 1) => (v == null || !Number.isFinite(v) ? '—' : `${v.toFixed(d)}%`);
  const spct = (v) => (v == null || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(1)}%`);
  const cls = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');

  // ---------- Words (English / casual Tagalog) ----------
  const T = {
    en: {
      title: 'VUL planner (where to put your monthly premium)',
      intro: 'Track your VUL funds and get a plan for each month: which funds your premium should go to so your mix stays where you want it. Free, and everything stays in this browser only. Nothing about your policy is sent anywhere.',
      total: 'Total value', asOfTile: 'Prices as of', change: 'Change vs last saved month', changeSub: 'includes new premiums', gain: 'Gain / loss vs what you paid', gainSub: 'type "total paid so far" below', funds: 'Funds',
      holdTitle: 'Your funds', asOf: 'Prices as of',
      holdHelp: 'Copy the units and unit price from your VUL app or statement. Value is units × unit price. Update them every month, then press "Save this month".',
      fund: 'Fund', units: 'Units', price: 'Unit price', value: 'Value', share: 'Share', type: 'Type', risk: 'Risk',
      addFund: 'Add fund', otherFund: 'Other fund…', pasteBtn: 'Paste from app',
      pasteHelp: 'Copy the "Fund holdings" text from your app and paste it here. The page reads the units and unit price of each fund it recognizes.',
      pasteGo: 'Read it', pasteOk: (n) => `Updated ${n} fund(s)${S.curAlloc ? ' and your premium allocation' : ''}.`, pasteNone: 'No fund names found. Check that the fund names were copied too.',
      planTitle: "This month's plan", profile: 'How much risk are you okay with?',
      pSafe: 'Safer', pBalanced: 'Balanced', pAggressive: 'Aggressive', pCustom: 'My own mix',
      helpSafe: 'Less ups and downs. More in mixed and bond funds. Good if you need the money in under 5 years.',
      helpBalanced: 'Middle ground. Mostly stocks, Philippine and global, with some cushion. Good for 5 to 10 years.',
      helpAggressive: 'Almost all stocks. Big swings, but usually the most growth if you can wait 10+ years.',
      helpCustom: 'Type your own target % in the table below. The targets should add up to 100%.',
      premium: 'Monthly premium (₱)', step: 'Your policy allows steps of',
      tilt: 'Buy-the-dip: if one market is 10%+ below its 1-year high, put up to 10 points more there this month',
      needPremium: 'Type your monthly premium above to see where to put it.',
      needTotal: 'Targets add up to', fixTotal: 'Make the targets add up to 100%.',
      now: 'Now', target: 'Target', thisMonth: 'This month', amount: 'Amount', after: 'After',
      setAlloc: 'Set your premium allocation (fund direction) to:',
      copy: 'Copy', copied: 'Copied',
      tilted: (m) => `Buy-the-dip is on: ${m} is on sale, so it got a few extra points this month.`,
      onTarget: 'Your mix is already close to your target. Just split this month by your target %.',
      switchTitle: 'Bigger fix (optional): fund switch',
      switchLine: (from, amt, to, months) => `${from} is way above target. Premiums alone would take about ${months} months to fix it. You can switch about ${amt} from it to ${to}.`,
      switchNote: 'Check your policy first: how many free switches you get per year, and if there is a fee.',
      swTitle: 'Fund switch (copy into your PRULink app)', swHelp: 'Moves money you already have so your mix matches your target right away. The monthly plan above only fixes it slowly with new premiums.',
      swStrength: 'How much to fix now', swFull: 'All the way', swHalf: 'Halfway',
      swNone: 'No switch needed. Your mix is already close to your target (or the moves would be too small).',
      swFrom: 'Switch from', swFromSub: 'Enter % of fund to switch out', swOut: 'Switch out %', swValue: 'Fund value', swUnits: 'Unit balance', swOutAmt: 'goes out', swAll: 'All',
      swTo: 'Switch to', swToSub: 'Split of the switched money', swInPct: 'Switch in %', swInAmt: 'comes in', swTotalMoved: 'Total moved',
      swAfter: 'Your mix after the switch:', swAfterNote: 'Peso amounts are estimates. The real amount uses the unit price on the day the switch goes through.',
      swSteps: [
        'In your PRULink app, open <b>Fund switch</b>.',
        `Under <b>Switch from</b>, type the <b>Switch out %</b> shown here for each fund. Use <b>All</b> where it says All. <b>Remove every other fund with the trash icon</b>, especially the funds you are switching <i>to</i>: the app won't let a fund be in both lists, so they won't show up under Switch to until you remove them. Removing a fund here doesn't sell it.`,
        'Press <b>Select</b>, pick the funds under <b>Switch to</b> here, and type their %.',
        'Check the summary, submit, then update the units here once the switch is done.',
      ],
      tip: 'Click a number to copy it.',
      alTitle: 'Premium allocation (copy into your PRULink app)',
      alHelp: 'Where each monthly premium goes. This is not a fund switch: it has no ₱10,000 minimum and doesn\'t use your free switch. Click a number to copy it.',
      alPanel: 'Premium allocation', alPanelSub: 'Allocation % of each premium (total must be 100%)', alPct: 'Allocation %',
      alPerMonth: 'per month', alZero: 'Set to 0% or remove it', alRemainder: 'Remainder',
      alWhy: 'Why this split: your mix now vs target',
      alLegend: 'Bar = how much of your money is in the fund now. Line = your target. New money goes to the funds below their line.',
      alSteps: [
        'In your PRULink app, find <b>Premium allocation</b> (also called premium redirection or fund direction). It is not the Fund switch screen.',
        'Type the % shown here for each fund. Set the others to 0% or remove them.',
        'Check that the total is 100%, then submit.',
        'Come back every month after updating your units: the split changes as your mix gets closer to target.',
      ],
      tdTitle: 'What to do in your PRULife account',
      tdAllocNow: 'Your premium allocation now:', tdAllocTo: 'change it to:', tdAllocSame: 'Your premium allocation already matches. Nothing to change this month.',
      tdNoSwitchTitle: "This month: don't do a fund switch. Change your premium allocation instead.",
      tdNoSwitchWhy: (min, need) => `PRULink needs at least ${min} switched out of each fund, and your fix is only about ${need}. Moving your new premiums does the same job for free, without using your free switch.`,
      tdMonths: (m) => `At your premium it takes about ${m} month${m === 1 ? '' : 's'}.`,
      tdCancelSwitch: 'If you are on the <b>Fund switch</b> screen now, press <b>Back</b> or <b>Cancel</b>. Don\'t submit it.',
      tdAllocOpen: 'Open <b>Premium allocation</b> (also called premium redirection or fund direction) for this policy and enter:',
      tdNoPremium: 'Type your monthly premium in "This month\'s plan" above to get this month\'s exact split. For now this shows your target split.',
      tdSubmit: 'Check that the total is <b>100%</b>, then submit.',
      tdNextMonth: 'Next month: update your units and prices here (or use "Paste from app"), press <b>Save this month</b>, and come back to this panel for the new split.',
      tdWhenSwitch: (min) => `A fund switch only makes sense once a fund is over its target by ${min} or more. This panel will tell you when.`,
      tdSwitchTitle: 'Do this fund switch, then set your premium allocation to your target',
      tdSwitchWhy: (amt) => `This moves about ${amt} and puts your mix on target right away.`,
      tdOpenSwitch: 'Open <b>Fund switch</b> for this policy.',
      tdTrash: 'Under <b>Switch from</b>, press the trash icon on:',
      tdFromEnter: 'Type the <b>Switch out %</b>:',
      tdToEnter: 'Press <b>Select</b>, tick these funds, press <b>Confirm</b>, and type the <b>Switch in %</b>:',
      tdCheckTotal: (amt) => `Check that <b>Total estimated switch value</b> is about <b>${amt}</b>, then submit. It uses your 1 free switch this policy year (1% fee if you already used it).`,
      tdThenAlloc: 'Then open <b>Premium allocation</b> and set your target split, so new premiums keep the mix:',
      tdOkTitle: 'Your mix is on target. Just keep your premium allocation at:',
      simTitle: 'Switch simulator', simHelp: 'Try your switch here first. Same steps as the app, and the numbers update as you type.',
      simFrom: 'Switch from', simFromSub: 'Enter % of fund to switch out', addFunds: 'Add funds', simEnterPh: 'Enter',
      simTo: 'Switch to', simToSub: 'Select allocation % of switch value (total must be 100%)', simSelectTitle: 'Select funds to switch to', simSelect: 'Select',
      simSelected: 'Selected funds', simConfirm: 'Confirm', simCancel: 'Cancel',
      simNoMore: 'No more funds to add. Add funds in "Your funds" first.', simToNone: 'No funds left. A fund can\'t be in both lists: remove it from "Switch from" (trash icon) first.',
      simTotal: 'Total estimated switch value', simRemainder: 'Remainder',
      simErrMin: (min) => `Minimum amount to switch for this plan is ${min}. Please change.`,
      simErrTo: 'Select funds to switch to.', simErrSum: (r) => `Switch in % must total 100% (remainder ${r}%).`,
      simEnter: 'Enter a switch-out % on at least one fund.', simBad: 'Switch-out % must be between 0 and 100.',
      simOk: 'Looks good. The app should accept this switch.',
      simFar: (f, after, tg) => `But it moves you away from your plan: ${f} ends up at ${after} vs your ${tg} target. Check the bars below before you submit.`,
      simFee: (fee) => `This uses your 1 free switch for this policy year. If you already used it, the fee is 1% of the amount, about ${fee}.`,
      simAfter: 'Your mix after this switch (green = closer to target, red = further)',
      simUse: 'Use suggestion', simUseNone: 'No suggestion that meets the minimum', simClear: 'Clear',
      swMinLabel: 'Minimum per fund (₱)',
      swMinTitle: "A switch won't work right now",
      swMinLine: (min, need) => `Your plan needs at least ${min} switched out of each fund, but your fix is only about ${need}. PRULink will reject it.`,
      swMinMonths: (m) => `Use the monthly plan above instead (change your premium allocation, no switch needed). At your premium it reaches your target in about ${m} month${m === 1 ? '' : 's'}, and your free switch stays unused.`,
      swMinNoPrem: 'Use the monthly plan above instead (change your premium allocation, no switch needed). Type your monthly premium to see how many months it takes.',
      swMinLong: 'Use the monthly plan above instead. It will take a long time with premiums alone, so consider a bigger switch later when the amount is over the minimum.',
      moodTitle: 'Market mood (for your stock funds)', loading: 'Loading…', moodErr: 'Market data is not available right now. The plan still works without it.',
      m1: '1 month', m3: '3 months', y1: '1 year', fromHigh: 'From 1-year high',
      moodSale: (p) => `On sale: ${p} below its 1-year high. Your monthly money buys more units now. Keep paying.`,
      moodHot: 'Near its high and going up. Keep the monthly as usual; just don\'t throw in a big extra all at once.',
      moodFalling: 'Falling lately. Don\'t stop paying: this is when your premium buys cheap units.',
      moodSteady: 'Moving sideways. Nothing special. Stick to the plan.',
      phFunds: 'Affects: Equity, Index Tracker, Growth, and part of Proactive',
      glFunds: 'Affects: Global Equity Navigator',
      histTitle: 'Monthly log', saveMonth: 'Save this month', saved: 'Saved',
      histHelp: 'Each month: update units and prices, press Save. This keeps a record so you can see how your money grows.',
      paid: 'Total premiums paid so far (₱, optional):',
      date: 'Date', change2: 'Change', premium2: 'Premium', allocUsed: 'Allocation used', del: 'Delete', noHist: 'Nothing saved yet.',
      howTitle: 'How it works and what to watch out for',
      notes: [
        '<b>Monthly plan:</b> it adds this month\'s premium to the funds that are below your target first, so over time your mix moves to the target without selling anything (no switch fees).',
        '<b>Peso-cost averaging:</b> paying the same amount every month buys more units when prices are low and fewer when high. Don\'t stop just because the market is down.',
        '<b>Prices are typed in by you.</b> There is no free live price feed for VUL funds, so copy the unit prices from your app or statement each month.',
        '<b>Not all of your premium is invested</b> in the first years of a VUL; part goes to charges and insurance. Your statement shows how much went into the funds.',
        '<b>Fund descriptions are simplified.</b> Read each fund\'s fact sheet for what it really holds, its fees and its risk level.',
        '<b>Check your policy rules:</b> the minimum allocation per fund (some need steps of 5% or 10%), how to change the premium allocation (premium redirection), and the free switches and fees.',
        'This is a planning tool, not financial advice. A licensed financial advisor can look at your full situation.',
      ],
    },
    tl: {
      title: 'VUL planner (saan ilalagay ang hulog mo buwan-buwan)',
      intro: 'I-track ang mga fund mo sa VUL at kumuha ng plano kada buwan: saang fund mapupunta ang hulog mo para tama pa rin ang hati ng pera mo. Libre ito, at dito lang sa browser mo naka-save lahat. Walang info ng policy mo ang pinapadala kahit saan.',
      total: 'Kabuuang halaga', asOfTile: 'Presyo noong', change: 'Galaw mula last month na na-save', changeSub: 'kasama ang bagong hulog', gain: 'Kita / lugi kumpara sa naibayad', gainSub: 'ilagay ang "total na naibayad" sa baba', funds: 'Mga fund',
      holdTitle: 'Mga fund mo', asOf: 'Presyo noong',
      holdHelp: 'Kopyahin ang units at unit price galing sa VUL app o statement mo. Ang value ay units × unit price. I-update kada buwan, tapos pindutin ang "I-save ngayong buwan".',
      fund: 'Fund', units: 'Units', price: 'Presyo kada unit', value: 'Halaga', share: 'Hati', type: 'Klase', risk: 'Risk',
      addFund: 'Magdagdag ng fund', otherFund: 'Ibang fund…', pasteBtn: 'I-paste galing app',
      pasteHelp: 'Kopyahin ang text ng "Fund holdings" sa app mo at i-paste dito. Babasahin ang units at unit price ng bawat fund na makilala.',
      pasteGo: 'Basahin', pasteOk: (n) => `Na-update ang ${n} fund${S.curAlloc ? ' at ang premium allocation mo' : ''}.`, pasteNone: 'Walang nakitang pangalan ng fund. Siguraduhing kasama ang pangalan ng fund sa kinopya.',
      planTitle: 'Plano ngayong buwan', profile: 'Gaano ka kakomportable sa risk?',
      pSafe: 'Mas safe', pBalanced: 'Sakto lang', pAggressive: 'Agresibo', pCustom: 'Sariling hati',
      helpSafe: 'Mas konti ang taas-baba. Mas marami sa halo at bond funds. Okay ito kung kailangan mo ang pera sa loob ng 5 taon.',
      helpBalanced: 'Gitna lang. Karamihan stocks, Pinas at abroad, pero may konting pang-cushion. Okay para sa 5 hanggang 10 taon.',
      helpAggressive: 'Halos puro stocks. Malaki ang taas-baba, pero kadalasan pinakamalaki ang tubo kung kaya mong maghintay ng 10+ taon.',
      helpCustom: 'Ilagay ang sarili mong target % sa table sa baba. Dapat 100% ang total.',
      premium: 'Hulog kada buwan (₱)', step: 'Pinapayagan ng policy mo ang',
      tilt: 'Buy-the-dip: kung ang isang market ay 10%+ baba sa pinakamataas nito ngayong taon, dagdagan ng hanggang 10 points doon ngayong buwan',
      needPremium: 'Ilagay ang hulog mo kada buwan sa taas para makita kung saan ilalagay.',
      needTotal: 'Total ng target ay', fixTotal: 'Gawing 100% ang total ng target.',
      now: 'Ngayon', target: 'Target', thisMonth: 'Ngayong buwan', amount: 'Halaga', after: 'Pagkatapos',
      setAlloc: 'Itakda ang premium allocation (fund direction) mo sa:',
      copy: 'Kopyahin', copied: 'Nakopya',
      tilted: (m) => `Naka-on ang buy-the-dip: naka-sale ang ${m}, kaya nadagdagan ito ng konti ngayong buwan.`,
      onTarget: 'Malapit na sa target ang hati mo. Hatiin lang ang hulog ngayong buwan ayon sa target %.',
      switchTitle: 'Mas mabilis na ayos (optional): fund switch',
      switchLine: (from, amt, to, months) => `Sobrang taas ng ${from} kumpara sa target. Kung hulog lang, mga ${months} buwan bago maayos. Pwede mong i-switch ang mga ${amt} mula dito papunta sa ${to}.`,
      switchNote: 'Silipin muna ang policy mo: ilang libreng switch kada taon, at kung may bayad.',
      swTitle: 'Fund switch (kopyahin sa PRULink app mo)', swHelp: 'Ililipat ang perang nandyan na para tumama agad ang hati mo sa target. Yung buwanang plano sa taas, dahan-dahan lang nag-aayos gamit ang bagong hulog.',
      swStrength: 'Gaano karami ang aayusin ngayon', swFull: 'Buo na', swHalf: 'Kalahati muna',
      swNone: 'Hindi kailangan mag-switch. Malapit na sa target ang hati mo (o sobrang liit ng ililipat).',
      swFrom: 'Switch from', swFromSub: 'Ilang % ng fund ang ilalabas', swOut: 'Switch out %', swValue: 'Fund value', swUnits: 'Unit balance', swOutAmt: 'ang lalabas', swAll: 'All',
      swTo: 'Switch to', swToSub: 'Hati ng perang ililipat', swInPct: 'Switch in %', swInAmt: 'ang papasok', swTotalMoved: 'Total na ililipat',
      swAfter: 'Hati mo pagkatapos ng switch:', swAfterNote: 'Tantya lang ang halaga sa piso. Ang totoong halaga ay base sa unit price sa araw na matuloy ang switch.',
      swSteps: [
        'Sa PRULink app mo, buksan ang <b>Fund switch</b>.',
        `Sa <b>Switch from</b>, i-type ang <b>Switch out %</b> na nandito para sa bawat fund. Pindutin ang <b>All</b> kung All ang nakalagay. <b>Tanggalin ang ibang fund gamit ang trash icon</b>, lalo na yung mga fund na lilipatan mo: hindi pwedeng nasa dalawang listahan ang isang fund, kaya hindi sila lalabas sa Switch to hangga't di mo sila tinatanggal. Hindi nito binebenta ang fund.`,
        'Pindutin ang <b>Select</b>, piliin ang mga fund na nasa <b>Switch to</b> dito, at i-type ang % nila.',
        'I-check ang summary, i-submit, tapos i-update dito ang units pag tapos na ang switch.',
      ],
      tip: 'I-click ang numero para makopya.',
      alTitle: 'Premium allocation (kopyahin sa PRULink app mo)',
      alHelp: 'Kung saan mapupunta ang bawat hulog mo. Hindi ito fund switch: walang ₱10,000 na minimum at hindi nagagamit ang libreng switch mo. I-click ang numero para makopya.',
      alPanel: 'Premium allocation', alPanelSub: 'Allocation % ng bawat hulog (dapat 100% ang total)', alPct: 'Allocation %',
      alPerMonth: 'kada buwan', alZero: 'Gawing 0% o tanggalin', alRemainder: 'Natitira',
      alWhy: 'Bakit ganito: hati mo ngayon vs target',
      alLegend: 'Bar = gaano kalaki ang pera mo sa fund ngayon. Linya = target mo. Ang bagong pera ay napupunta sa mga fund na kulang pa sa linya.',
      alSteps: [
        'Sa PRULink app mo, hanapin ang <b>Premium allocation</b> (o premium redirection / fund direction). Hindi ito yung Fund switch.',
        'I-type ang % na nandito para sa bawat fund. Gawing 0% o tanggalin ang iba.',
        'Siguraduhing 100% ang total, tapos i-submit.',
        'Bumalik kada buwan pagka-update ng units: nagbabago ang hati habang lumalapit sa target.',
      ],
      tdTitle: 'Ano ang gagawin sa PRULife account mo',
      tdAllocNow: 'Premium allocation mo ngayon:', tdAllocTo: 'gawin itong:', tdAllocSame: 'Tugma na ang premium allocation mo. Walang babaguhin ngayong buwan.',
      tdNoSwitchTitle: 'Ngayong buwan: wag mag-fund switch. Palitan na lang ang premium allocation.',
      tdNoSwitchWhy: (min, need) => `Kailangan ng PRULink ng at least ${min} na ililipat kada fund, pero mga ${need} lang ang kailangang ayusin. Ganun din ang epekto kung ililipat lang ang bagong hulog, libre pa at hindi nagagamit ang libreng switch mo.`,
      tdMonths: (m) => `Sa hulog mo, mga ${m} buwan lang.`,
      tdCancelSwitch: 'Kung nasa <b>Fund switch</b> screen ka ngayon, pindutin ang <b>Back</b> o <b>Cancel</b>. Wag i-submit.',
      tdAllocOpen: 'Buksan ang <b>Premium allocation</b> (o premium redirection / fund direction) ng policy na ito at ilagay:',
      tdNoPremium: 'Ilagay ang hulog mo kada buwan sa "Plano ngayong buwan" sa taas para makuha ang eksaktong hati ngayong buwan. Sa ngayon, target na hati muna ang nakalagay.',
      tdSubmit: 'Siguraduhing <b>100%</b> ang total, tapos i-submit.',
      tdNextMonth: 'Sa susunod na buwan: i-update dito ang units at presyo (o gamitin ang "I-paste galing app"), pindutin ang <b>I-save ngayong buwan</b>, at bumalik dito para sa bagong hati.',
      tdWhenSwitch: (min) => `Saka lang sulit mag-fund switch kapag lumampas ng ${min} o higit pa ang isang fund sa target nito. Sasabihin ito ng panel na ito.`,
      tdSwitchTitle: 'Gawin ang fund switch na ito, tapos itakda ang premium allocation sa target mo',
      tdSwitchWhy: (amt) => `Ililipat nito ang mga ${amt} at tatama agad ang hati mo sa target.`,
      tdOpenSwitch: 'Buksan ang <b>Fund switch</b> ng policy na ito.',
      tdTrash: 'Sa <b>Switch from</b>, pindutin ang trash icon sa:',
      tdFromEnter: 'I-type ang <b>Switch out %</b>:',
      tdToEnter: 'Pindutin ang <b>Select</b>, i-check ang mga fund na ito, pindutin ang <b>Confirm</b>, at i-type ang <b>Switch in %</b>:',
      tdCheckTotal: (amt) => `Siguraduhing mga <b>${amt}</b> ang <b>Total estimated switch value</b>, tapos i-submit. Gagamitin nito ang 1 libreng switch mo ngayong policy year (1% ang bayad kung nagamit mo na).`,
      tdThenAlloc: 'Tapos buksan ang <b>Premium allocation</b> at ilagay ang target na hati, para manatiling tama ang hati sa bagong hulog:',
      tdOkTitle: 'Tama na ang hati mo. Panatilihin lang ang premium allocation sa:',
      simTitle: 'Switch simulator', simHelp: 'Subukan muna dito ang switch mo. Parehong steps sa app, at nag-a-update agad ang numbers habang nagta-type ka.',
      simFrom: 'Switch from', simFromSub: 'Ilang % ng fund ang ilalabas', addFunds: 'Add funds', simEnterPh: 'Enter',
      simTo: 'Switch to', simToSub: 'Hati ng switch value kada fund (dapat 100% ang total)', simSelectTitle: 'Pumili ng fund na lilipatan', simSelect: 'Select',
      simSelected: 'Napiling fund', simConfirm: 'Confirm', simCancel: 'Cancel',
      simNoMore: 'Wala nang fund na madadagdag. Magdagdag muna sa "Mga fund mo".', simToNone: 'Wala nang fund na pwedeng piliin. Hindi pwedeng nasa dalawang listahan ang isang fund: tanggalin muna sa "Switch from" (trash icon).',
      simTotal: 'Total estimated switch value', simRemainder: 'Natitira',
      simErrMin: (min) => `Ang minimum na ililipat sa plan na ito ay ${min} kada fund. Palitan mo.`,
      simErrTo: 'Pumili ng fund na lilipatan.', simErrSum: (r) => `Dapat 100% ang total ng switch in (natitira ${r}%).`,
      simEnter: 'Maglagay ng switch-out % sa kahit isang fund.', simBad: 'Dapat 0 hanggang 100 ang switch-out %.',
      simOk: 'Okay na. Dapat tanggapin ito ng app.',
      simFar: (f, after, tg) => `Pero lalayo ka sa plano mo: magiging ${after} ang ${f} kumpara sa target na ${tg}. Silipin muna ang bars sa baba bago i-submit.`,
      simFee: (fee) => `Gagamitin nito ang 1 libreng switch mo ngayong policy year. Kung nagamit mo na, may bayad na 1%, mga ${fee}.`,
      simAfter: 'Hati mo pagkatapos ng switch (green = lumapit sa target, red = lumayo)',
      simUse: 'Gamitin ang suggestion', simUseNone: 'Walang suggestion na pasok sa minimum', simClear: 'I-clear',
      swMinLabel: 'Minimum kada fund (₱)',
      swMinTitle: 'Hindi pa pwede mag-switch ngayon',
      swMinLine: (min, need) => `Kailangan ng plan mo ng at least ${min} na ililipat kada fund, pero mga ${need} lang ang kailangang ayusin. Ire-reject ito ng PRULink.`,
      swMinMonths: (m) => `Gamitin na lang ang buwanang plano sa taas (palitan ang premium allocation, walang switch). Sa hulog mo, aabot sa target sa mga ${m} buwan, at nakatabi pa ang libreng switch mo.`,
      swMinNoPrem: 'Gamitin na lang ang buwanang plano sa taas (palitan ang premium allocation, walang switch). Ilagay ang hulog mo kada buwan para makita kung ilang buwan.',
      swMinLong: 'Gamitin na lang ang buwanang plano sa taas. Matagal kung hulog lang, kaya pwedeng mag-switch na lang pag lumampas na sa minimum ang kailangang ilipat.',
      moodTitle: 'Lagay ng market (para sa stock funds mo)', loading: 'Naglo-load…', moodErr: 'Walang market data ngayon. Gumagana pa rin ang plano kahit wala ito.',
      m1: '1 buwan', m3: '3 buwan', y1: '1 taon', fromHigh: 'Mula sa pinakamataas (1 taon)',
      moodSale: (p) => `Naka-sale: ${p} baba sa pinakamataas nito ngayong taon. Mas maraming units ang nabibili ng hulog mo ngayon. Tuloy lang.`,
      moodHot: 'Malapit sa pinakamataas at paakyat. Tuloy lang ang monthly, pero wag biglang ibuhos ang malaking extra.',
      moodFalling: 'Pababa nitong mga nakaraan. Wag ihinto ang hulog: ngayon ka nakakabili ng murang units.',
      moodSteady: 'Patagilid lang. Walang espesyal. Tuloy lang ang plano.',
      phFunds: 'Tinatamaan: Equity, Index Tracker, Growth, at parte ng Proactive',
      glFunds: 'Tinatamaan: Global Equity Navigator',
      histTitle: 'Buwanang log', saveMonth: 'I-save ngayong buwan', saved: 'Na-save',
      histHelp: 'Kada buwan: i-update ang units at presyo, tapos pindutin ang Save. Para may record ka kung paano lumalago ang pera mo.',
      paid: 'Total na naibayad na (₱, optional):',
      date: 'Petsa', change2: 'Galaw', premium2: 'Hulog', allocUsed: 'Hati na ginamit', del: 'Burahin', noHist: 'Wala pang na-save.',
      howTitle: 'Paano ito gumagana at mga dapat tandaan',
      notes: [
        '<b>Buwanang plano:</b> inuuna nitong lagyan ang mga fund na kulang sa target mo, kaya unti-unting naaayos ang hati nang walang binebenta (walang switch fee).',
        '<b>Peso-cost averaging:</b> pag pare-pareho ang hulog mo kada buwan, mas maraming units ang nabibili pag mura, mas konti pag mahal. Wag huminto dahil lang bagsak ang market.',
        '<b>Ikaw ang naglalagay ng presyo.</b> Walang libreng live na presyo ang VUL funds, kaya kopyahin ang unit price galing app o statement mo kada buwan.',
        '<b>Hindi lahat ng hulog mo ay napupunta sa fund</b> sa unang mga taon ng VUL; may parte para sa charges at insurance. Makikita sa statement mo kung magkano talaga ang pumasok.',
        '<b>Pinasimple lang ang paliwanag ng mga fund.</b> Basahin ang fact sheet ng bawat fund para sa laman, fees at risk nito.',
        '<b>Silipin ang rules ng policy mo:</b> minimum na % kada fund (may iba na 5% o 10% ang step), paano palitan ang premium allocation (premium redirection), at ilang libreng switch at magkano ang fee.',
        'Pang-plano lang ito, hindi financial advice. Mas makakatulong ang licensed financial advisor kung titingnan ang buong sitwasyon mo.',
      ],
    },
  };
  let lang = localStorage.getItem('sg:lang') === 'tl' ? 'tl' : 'en';
  const t = (k) => T[lang][k] ?? T.en[k] ?? k;

  // ---------- Funds ----------
  const CATS = {
    phStock: { en: 'PH stocks', tl: 'Stocks sa Pinas', risk: 'high' },
    global: { en: 'Global stocks', tl: 'Stocks sa abroad', risk: 'high' },
    balanced: { en: 'Mix', tl: 'Halo', risk: 'med' },
    bond: { en: 'Bonds', tl: 'Bonds', risk: 'low' },
    cash: { en: 'Cash', tl: 'Cash', risk: 'low' },
  };
  const RISK = { high: { en: 'High', tl: 'Mataas' }, med: { en: 'Medium', tl: 'Katamtaman' }, low: { en: 'Low', tl: 'Mababa' } };
  const CATALOG = [
    { key: 'equity index tracker', code: 'EITF', name: 'Equity Index Tracker Fund', cat: 'phStock', en: 'Follows the PSEi, the top 30 Philippine companies.', tl: 'Sinusundan lang ang PSEi, yung top 30 na kumpanya sa Pinas.' },
    { key: 'global equity navigator', code: 'PGEN', name: 'Global Equity Navigator Fund', cat: 'global', en: 'Stocks from around the world.', tl: "Stocks sa iba't ibang bansa." },
    { key: 'proactive', code: 'PDYN', name: 'Proactive Fund', cat: 'balanced', en: 'Stocks and bonds; the manager shifts the mix as the market changes.', tl: 'Halo ng stocks at bonds; ginagalaw ng manager depende sa market.' },
    { key: 'growth', code: 'PGRW', name: 'Growth Fund', cat: 'phStock', en: 'Mostly Philippine stocks, with some bonds.', tl: 'Halos puro stocks sa Pinas, may konting bonds.' },
    { key: 'equity fund', code: 'PEQT', name: 'PRULink Equity Fund', cat: 'phStock', en: 'Philippine stocks picked by the fund manager.', tl: 'Stocks sa Pinas na pinipili ng fund manager.' },
    { key: 'managed', name: 'Managed Fund', cat: 'balanced', en: 'Mostly bonds, with some stocks.', tl: 'Karamihan bonds, may konting stocks.' },
    { key: 'bond', name: 'Bond Fund', cat: 'bond', en: 'Mostly Philippine bonds. Steadier, slower growth.', tl: 'Karamihan bonds sa Pinas. Mas steady pero mabagal lumago.' },
    { key: 'money market', name: 'Money Market Fund', cat: 'cash', en: 'Short-term deposits. Very steady, very low growth.', tl: 'Parang savings. Sobrang steady pero halos di lumalago.' },
  ];
  // Longest names first, so "equity index tracker" wins over "equity fund".
  const known = (name) => CATALOG.find((c) => name.toLowerCase().includes(c.key));
  const val = (f) => Math.round((f.units || 0) * (f.price || 0) * 100) / 100; // statements round each fund to the centavo

  // Sample starting data for a first visit. Replace it with your own (type it in or "Paste from app"); it's saved in this browser only.
  const SEED_FUNDS = [
    ['Equity Index Tracker Fund', 5000, 1.0],
    ['Global Equity Navigator Fund', 2000, 1.5],
    ['Proactive Fund', 1500, 2.0],
    ['Growth Fund', 300, 3.0],
  ];
  function seed() {
    const funds = SEED_FUNDS.map(([name, units, price], i) => ({ id: `f${i}`, name, cat: known(name)?.cat || 'phStock', units, price }));
    const s = { v: 1, asOf: '2026-12-04', profile: 'balanced', targets: {}, premium: '', step: 1, tilt: false, paid: '', funds, history: [] };
    s.history.push(snapshot(s));
    return s;
  }
  function snapshot(s, extra = {}) {
    return { date: s.asOf, total: s.funds.reduce((a, f) => a + val(f), 0), funds: s.funds.map((f) => ({ name: f.name, units: f.units, price: f.price })), ...extra };
  }

  let S;
  try { S = JSON.parse(localStorage.getItem('sg:vul')); } catch { S = null; }
  if (!S || S.v !== 1) S = seed();
  const save = () => localStorage.setItem('sg:vul', JSON.stringify(S));

  // ---------- Targets ----------
  const PROFILES = {
    safe: { phStock: 25, global: 15, balanced: 35, bond: 20, cash: 5 },
    balanced: { phStock: 40, global: 30, balanced: 20, bond: 10, cash: 0 },
    aggressive: { phStock: 50, global: 40, balanced: 10, bond: 0, cash: 0 },
  };
  // Round a set of percentages to multiples of `step` that still add up to exactly 100.
  function roundTo(obj, step) {
    const ids = Object.keys(obj);
    if (!ids.length) return {};
    const tot = ids.reduce((a, id) => a + obj[id], 0) || 1;
    const raw = ids.map((id) => (obj[id] / tot) * (100 / step));
    const fl = raw.map(Math.floor);
    const left = 100 / step - fl.reduce((a, b) => a + b, 0);
    raw.map((r, i) => [r - fl[i], i]).sort((a, b) => b[0] - a[0]).slice(0, left).forEach(([, i]) => fl[i]++);
    return Object.fromEntries(ids.map((id, i) => [id, fl[i] * step]));
  }
  // Profile weights are per type of fund. A type you don't own passes its share to the types you do,
  // and inside a type the share is split by how much you already hold in each fund.
  function presetTargets(profile) {
    const w = PROFILES[profile];
    const cats = [...new Set(S.funds.map((f) => f.cat))];
    const wsum = cats.reduce((a, c) => a + (w[c] || 0), 0);
    const out = {};
    for (const c of cats) {
      const group = S.funds.filter((f) => f.cat === c);
      const gv = group.reduce((a, f) => a + val(f), 0);
      const cw = wsum ? (w[c] || 0) / wsum : 1 / cats.length;
      group.forEach((f) => { out[f.id] = cw * 100 * (gv > 0 ? val(f) / gv : 1 / group.length); });
    }
    return roundTo(out, 1);
  }
  const targets = () => (S.profile === 'custom' ? Object.fromEntries(S.funds.map((f) => [f.id, num(S.targets[f.id]) ?? 0])) : presetTargets(S.profile));

  // ---------- Monthly plan ----------
  let market = null;
  function buildPlan() {
    const tg = targets();
    const tsum = Object.values(tg).reduce((a, b) => a + b, 0);
    const P = num(S.premium);
    const total = S.funds.reduce((a, f) => a + val(f), 0);
    if (Math.abs(tsum - 100) > 0.01) return { tg, tsum, error: 'total' };
    if (!P || P <= 0) return { tg, tsum, error: 'premium' };

    // Money goes first to the funds that are furthest below target after this month's premium.
    const nt = total + P;
    const short = S.funds.map((f) => Math.max(0, (tg[f.id] / 100) * nt - val(f)));
    const sh = short.reduce((a, b) => a + b, 0);
    let raw = S.funds.map((f, i) => (sh > 0 ? (short[i] / sh) * 100 : tg[f.id]));

    // Optional buy-the-dip tilt: up to 10 points toward a stock market that is 10%+ below its 1-year high.
    let tilted = null;
    if (S.tilt && market) {
      const sale = (m) => m && m.fromHigh <= -10;
      const grp = (f) => (f.cat === 'phStock' ? 'ph' : f.cat === 'global' ? 'global' : 'other');
      const dip = sale(market.ph) && !sale(market.global) ? 'ph' : sale(market.global) && !sale(market.ph) ? 'global' : null;
      if (dip) {
        const into = S.funds.map((f, i) => (grp(f) === dip ? i : -1)).filter((i) => i >= 0);
        const from = S.funds.map((f, i) => (grp(f) !== dip ? i : -1)).filter((i) => i >= 0);
        const fromSum = from.reduce((a, i) => a + raw[i], 0);
        const move = Math.min(10, fromSum);
        const intoW = into.reduce((a, i) => a + (tg[S.funds[i].id] || 1), 0);
        if (move > 0 && into.length) {
          from.forEach((i) => { raw[i] -= fromSum ? (raw[i] / fromSum) * move : 0; });
          into.forEach((i) => { raw[i] += ((tg[S.funds[i].id] || 1) / intoW) * move; });
          tilted = market[dip].label;
        }
      }
    }
    const alloc = roundTo(Object.fromEntries(S.funds.map((f, i) => [f.id, Math.max(0, raw[i])])), S.step);
    const rows = S.funds.map((f) => {
      const amt = (alloc[f.id] / 100) * P;
      return { f, now: total ? (val(f) / total) * 100 : 0, target: tg[f.id], pct: alloc[f.id], amt, after: ((val(f) + amt) / nt) * 100 };
    });
    const onTarget = rows.every((r) => Math.abs(r.now - r.target) < 3);

    // A fund far above target that premiums alone would take over a year to fix: suggest a switch.
    const switches = [];
    const under = rows.filter((r) => r.now < r.target).sort((a, b) => (b.target - b.now) - (a.target - a.now));
    for (const r of rows) {
      if (r.now - r.target < 10 || !under.length) continue;
      const months = r.target > 0 ? Math.ceil((val(r.f) / (r.target / 100) - total) / P) : Infinity;
      if (months <= 12 || val(r.f) - (r.target / 100) * total < swMin()) continue;
      switches.push({ from: r.f.name, amt: val(r.f) - (r.target / 100) * total, to: under[0].f.name, months: Number.isFinite(months) ? months : '∞' });
    }
    return { tg, tsum, rows, P, tilted, onTarget, switches };
  }

  // ---------- Render ----------
  function renderStatic() {
    document.documentElement.lang = lang === 'tl' ? 'fil' : 'en';
    document.querySelectorAll('[data-t]').forEach((el) => { el.textContent = t(el.dataset.t); });
    document.querySelectorAll('#langSeg button').forEach((b) => b.classList.toggle('on', b.dataset.v === lang));
    $('notes').innerHTML = t('notes').map((n) => `<li>${n}</li>`).join('');
    $('addSel').innerHTML = CATALOG.map((c, i) => `<option value="${i}">${esc(c.name)}</option>`).join('') + `<option value="other">${esc(t('otherFund'))}</option>`;
  }

  function renderStats() {
    const total = S.funds.reduce((a, f) => a + val(f), 0);
    const prev = [...S.history].reverse().find((h) => h.date < S.asOf);
    const chg = prev ? total - prev.total : null;
    const paid = num(S.paid);
    const tile = (label, value, sub, c = '') => `<div class="stat"><small>${esc(label)}</small><b class="${c}">${value}</b><span class="muted small">${sub}</span></div>`;
    const d = S.asOf ? new Date(`${S.asOf}T00:00:00`).toLocaleDateString(lang === 'tl' ? 'fil-PH' : 'en-PH', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
    $('stats').innerHTML = [
      tile(t('total'), peso(total), `${S.funds.length} ${esc(t('funds').toLowerCase())}`),
      tile(t('asOfTile'), d, ''),
      tile(t('change'), chg == null ? '—' : `${chg >= 0 ? '+' : '−'}${peso(Math.abs(chg))}`, prev ? `${esc(t('changeSub'))} · ${prev.date}` : esc(t('noHist')), cls(chg)),
      tile(t('gain'), paid ? `${total - paid >= 0 ? '+' : '−'}${peso(Math.abs(total - paid))}` : '—', paid ? spct(((total - paid) / paid) * 100) : esc(t('gainSub')), paid ? cls(total - paid) : ''),
      tile(t('funds'), S.funds.length, [...new Set(S.funds.map((f) => CATS[f.cat][lang]))].map(esc).join(' · ')),
    ].join('');
  }

  function renderHoldings() {
    const total = S.funds.reduce((a, f) => a + val(f), 0);
    const tg = targets();
    const custom = S.profile === 'custom';
    $('asOf').value = S.asOf || '';
    $('holdTbl').innerHTML = `<thead><tr><th>${esc(t('fund'))}</th><th class="r">${esc(t('units'))}</th><th class="r">${esc(t('price'))}</th><th class="r">${esc(t('value'))}</th><th class="r">${esc(t('share'))}</th><th class="r">${esc(t('target'))}</th><th></th></tr></thead><tbody>${S.funds.map((f) => {
      const k = known(f.name);
      const share = total ? (val(f) / total) * 100 : 0;
      const desc = k ? k[lang] : '';
      const cat = CATS[f.cat];
      return `<tr data-id="${f.id}">
        <td><b>${esc(f.name)}</b><div class="small muted">${esc(desc)}</div>
          <div class="small"><select class="vin mini" data-k="cat">${Object.keys(CATS).map((c) => `<option value="${c}" ${c === f.cat ? 'selected' : ''}>${esc(CATS[c][lang])}</option>`).join('')}</select>
          <span class="risk r-${cat.risk}">${esc(t('risk'))}: ${esc(RISK[cat.risk][lang])}</span></div></td>
        <td class="r"><input class="vin num" data-k="units" inputmode="decimal" value="${f.units ?? ''}" /></td>
        <td class="r"><input class="vin num" data-k="price" inputmode="decimal" value="${f.price ?? ''}" /></td>
        <td class="r mono">${peso(val(f))}</td>
        <td class="r mono">${pct(share)}<div class="mbar"><i style="width:${Math.min(100, share)}%"></i></div></td>
        <td class="r">${custom ? `<input class="vin num tgt" data-k="target" inputmode="decimal" value="${S.targets[f.id] ?? ''}" />%` : `<span class="mono">${tg[f.id]}%</span>`}</td>
        <td><button class="x" data-k="del" title="${esc(t('del'))}">✕</button></td></tr>`;
    }).join('')}</tbody><tfoot><tr><td><b>${esc(t('total'))}</b></td><td></td><td></td><td class="r mono"><b>${peso(total)}</b></td><td class="r mono">100%</td><td class="r mono">${Object.values(tg).reduce((a, b) => a + b, 0)}%</td><td></td></tr></tfoot>`;
  }

  function renderPlan() {
    if ($('simBox')?.firstChild) setTimeout(renderSim, 0);
    document.querySelectorAll('#profileSeg button').forEach((b) => b.classList.toggle('on', b.dataset.v === S.profile));
    document.querySelectorAll('#stepSeg button').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === S.step));
    $('profileHelp').textContent = t({ safe: 'helpSafe', balanced: 'helpBalanced', aggressive: 'helpAggressive', custom: 'helpCustom' }[S.profile]);
    if (document.activeElement !== $('premium')) $('premium').value = S.premium ?? '';
    $('tilt').checked = !!S.tilt;

    const p = buildPlan();
    renderAlloc(p);
    if (p.error === 'total') { $('plan').innerHTML = `<p class="warnline">${esc(t('needTotal'))} ${p.tsum}%. ${esc(t('fixTotal'))}</p>`; return; }
    if (p.error === 'premium') { $('plan').innerHTML = `<p class="muted">${esc(t('needPremium'))}</p>`; return; }
    const line = p.rows.filter((r) => r.pct > 0).map((r) => `${r.f.name} ${r.pct}%`).join(', ');
    $('plan').innerHTML = `
      <table class="vtbl plan-tbl"><thead><tr><th>${esc(t('fund'))}</th><th class="r">${esc(t('now'))}</th><th class="r">${esc(t('target'))}</th><th class="r">${esc(t('thisMonth'))}</th><th class="r">${esc(t('amount'))}</th><th class="r">${esc(t('after'))}</th></tr></thead>
      <tbody>${p.rows.map((r) => `<tr class="${r.pct > 0 ? '' : 'dim'}"><td>${esc(r.f.name)}</td><td class="r mono">${pct(r.now)}</td><td class="r mono">${r.target}%</td><td class="r mono big">${r.pct}%</td><td class="r mono">${peso(r.amt)}</td><td class="r mono ${Math.abs(r.after - r.target) < Math.abs(r.now - r.target) ? 'up' : ''}">${pct(r.after)}</td></tr>`).join('')}</tbody></table>
      ${p.onTarget ? `<p class="small muted">${esc(t('onTarget'))}</p>` : ''}
      ${p.tilted ? `<p class="small okline">${esc(t('tilted')(p.tilted))}</p>` : ''}
      <a href="#allocCard" class="small">${esc(t('alTitle'))} ↓</a>
      <div class="alloc-line"><div class="small muted">${esc(t('setAlloc'))}</div><div class="mono">${esc(line)}</div><button class="btn" id="copyBtn">${esc(t('copy'))}</button></div>
      ${p.switches.length ? `<div class="switch"><b>${esc(t('switchTitle'))}</b>${p.switches.map((s) => `<p>${esc(t('switchLine')(s.from, peso(s.amt), s.to, s.months))}</p>`).join('')}<p class="small muted">${esc(t('switchNote'))}</p><a href="#swCard" class="small">${esc(t('swTitle'))} ↓</a></div>` : ''}`;
    $('copyBtn').onclick = () => {
      navigator.clipboard?.writeText(line).then(() => { $('copyBtn').textContent = t('copied'); setTimeout(() => { $('copyBtn').textContent = t('copy'); }, 1500); });
    };
  }

  function renderMood() {
    if (market === 'error') { $('mood').innerHTML = `<p class="muted small">${esc(t('moodErr'))}</p>`; return; }
    if (!market) return;
    const say = (m) => (m.fromHigh <= -15 ? t('moodSale')(pct(Math.abs(m.fromHigh))) : m.trend === 'down' ? t('moodFalling') : m.trend === 'up' && m.fromHigh > -5 ? t('moodHot') : t('moodSteady'));
    const label = (m) => (lang === 'tl' ? m.label.replace('Global stocks', 'Stocks sa abroad').replace('in pesos', 'sa piso') : m.label);
    const box = (m, who) => `<div class="vmood">
      <div class="vmood-h"><b>${esc(label(m))}</b><span class="small muted">${esc(who)}</span></div>
      <div class="vmood-k"><span>${esc(t('m1'))}<b class="${cls(m.chg1m)}">${spct(m.chg1m)}</b></span><span>${esc(t('m3'))}<b class="${cls(m.chg3m)}">${spct(m.chg3m)}</b></span><span>${esc(t('y1'))}<b class="${cls(m.chg1y)}">${spct(m.chg1y)}</b></span><span>${esc(t('fromHigh'))}<b class="${cls(m.fromHigh)}">${spct(m.fromHigh)}</b></span></div>
      <p>${esc(say(m))}</p></div>`;
    $('mood').innerHTML = box(market.ph, t('phFunds')) + box(market.global, t('glFunds'));
    $('moodAsOf').textContent = new Date(market.asOf).toLocaleString(lang === 'tl' ? 'fil-PH' : 'en-PH', { dateStyle: 'medium', timeStyle: 'short' });
  }

  function renderHistory() {
    if (document.activeElement !== $('paid')) $('paid').value = S.paid ?? '';
    const h = [...S.history].sort((a, b) => (a.date < b.date ? -1 : 1));
    if (!h.length) { $('histTbl').innerHTML = `<tr><td class="muted">${esc(t('noHist'))}</td></tr>`; return; }
    $('histTbl').innerHTML = `<thead><tr><th>${esc(t('date'))}</th><th class="r">${esc(t('total'))}</th><th class="r">${esc(t('change2'))}</th><th class="r">${esc(t('premium2'))}</th><th>${esc(t('allocUsed'))}</th><th></th></tr></thead><tbody>${h.map((x, i) => {
      const c = i ? x.total - h[i - 1].total : null;
      return `<tr><td class="mono">${esc(x.date)}</td><td class="r mono">${peso(x.total)}</td><td class="r mono ${cls(c)}">${c == null ? '—' : `${c >= 0 ? '+' : '−'}${peso(Math.abs(c))}`}</td><td class="r mono">${x.premium ? peso(x.premium) : '—'}</td><td class="small">${esc(x.alloc || '—')}</td><td><button class="x" data-date="${esc(x.date)}" title="${esc(t('del'))}">✕</button></td></tr>`;
    }).reverse().join('')}</tbody>`;
  }

  // ---------- Premium allocation card (laid out like the PRULink screen, numbers click-to-copy) ----------
  function renderAlloc(p) {
    const box = $('allocBox');
    if (p.error === 'total') { box.innerHTML = `<p class="warnline">${esc(t('fixTotal'))}</p>`; return; }
    if (p.error === 'premium') { box.innerHTML = `<p class="muted">${esc(t('needPremium'))}</p>`; return; }
    const cp = (v) => `<button class="cp big" data-copy="${esc(v)}" title="${esc(t('copy'))}">${esc(v)}</button>`;
    const on = p.rows.filter((r) => r.pct > 0);
    const off = p.rows.filter((r) => r.pct === 0);
    box.innerHTML = `
      <div class="al-grid">
        <div class="sw-col al-panel">
          <div class="sw-h"><b>${esc(t('alPanel'))}</b><span class="small muted">${esc(t('alPanelSub'))}</span></div>
          <table class="vtbl"><thead><tr><th>${esc(t('fund'))}</th><th class="r">${esc(t('alPct'))}</th></tr></thead><tbody>
          ${on.map((r) => `<tr><td><b>${esc(fullName(r.f))}</b><div class="small muted">≈ ${peso(r.amt)} ${esc(t('alPerMonth'))}</div></td><td class="r">${cp(String(r.pct))}<span class="muted"> %</span></td></tr>`).join('')}
          ${off.map((r) => `<tr class="dim"><td>${esc(fullName(r.f))}<div class="small muted">${esc(t('alZero'))}</div></td><td class="r"><span class="zero">0</span><span class="muted"> %</span></td></tr>`).join('')}
          </tbody></table>
          <div class="al-total"><b class="up">100%</b><span class="small muted">${esc(t('alRemainder'))} 0%</span></div>
        </div>
        <div class="al-side">
          <div class="sw-h"><b>${esc(t('alWhy'))}</b></div>
          ${p.rows.map((r) => {
            const w = Math.min(100, r.now); const tw = Math.min(100, r.target);
            return `<div class="al-bar"><div class="al-bar-h"><span>${esc(r.f.name.replace(/^PRULink\s+/i, '').replace(/\s+Fund$/i, ''))}</span><span class="mono small">${pct(r.now, 0)} → <b>${r.target}%</b></span></div>
              <div class="al-track"><i style="width:${w}%"></i><em style="left:${tw}%"></em></div></div>`;
          }).join('')}
          <p class="small muted">${esc(t('alLegend'))}</p>
          <ol class="sw-steps">${t('alSteps').map((x) => `<li>${x}</li>`).join('')}</ol>
        </div>
      </div>`;
  }

  // ---------- Fund switch (same shape as the PRULink "Fund switch" screen) ----------
  // Switch from: % of each over-target fund to switch out. Switch to: how the switched money is split.
  const fullName = (f) => { const k = known(f.name); const n = /^prulink/i.test(f.name) ? f.name : `PRULink ${f.name}`; return k?.code ? `${n} [${k.code}]` : n; };
  const swMin = () => num(S.swMin) ?? 10000;
  // Months of premiums (sent to under-target funds first) until every fund is within 2 points of target.
  function monthsToTarget() {
    const P = num(S.premium); const tg = targets();
    if (!P || P <= 0) return null;
    const v = S.funds.map((f) => val(f));
    for (let m = 0; m <= 120; m++) {
      const T = v.reduce((a, b) => a + b, 0);
      if (S.funds.every((f, i) => Math.abs((v[i] / T) * 100 - tg[f.id]) <= 2)) return m;
      const nt = T + P;
      const sh = S.funds.map((f, i) => Math.max(0, (tg[f.id] / 100) * nt - v[i]));
      const ss = sh.reduce((a, b) => a + b, 0) || 1;
      sh.forEach((x, i) => { v[i] += (x / ss) * P; });
    }
    return Infinity;
  }
  function buildSwitch() {
    const tg = targets();
    if (Math.abs(Object.values(tg).reduce((a, b) => a + b, 0) - 100) > 0.01) return { error: 'total' };
    const total = S.funds.reduce((a, f) => a + val(f), 0);
    if (!total) return { from: [], to: [] };
    const strength = (S.swStrength ?? 100) / 100;
    const gap = (f) => val(f) - (tg[f.id] / 100) * total; // + over target, - under
    const minAmt = Math.max(100, total * 0.01); // skip tiny moves (less than 1% of the total or ₱100)
    const cand = S.funds.filter((f) => gap(f) > 0 && (gap(f) * strength >= minAmt || tg[f.id] === 0) && val(f) > 0).map((f) => {
      const all = tg[f.id] === 0;
      const outPct = all ? 100 : Math.min(100, Math.round(((gap(f) * strength) / val(f)) * 100));
      return { f, all, outPct, amt: (outPct / 100) * val(f) };
    }).filter((r) => r.outPct > 0);
    // PRULink plans have a minimum peso amount per fund switched out; smaller moves are rejected.
    const tooSmall = cand.filter((r) => r.amt < swMin());
    const from = cand.filter((r) => r.amt >= swMin());
    if (!from.length && tooSmall.length) return { min: true, need: tooSmall.reduce((a, r) => a + r.amt, 0), months: monthsToTarget() };
    const moved = from.reduce((a, r) => a + r.amt, 0);
    const under = S.funds.filter((f) => gap(f) < 0);
    const need = under.reduce((a, f) => a - gap(f), 0);
    const toPct = need ? roundTo(Object.fromEntries(under.map((f) => [f.id, -gap(f)])), S.step) : {};
    const to = under.filter((f) => toPct[f.id] > 0).map((f) => ({ f, pct: toPct[f.id], amt: (toPct[f.id] / 100) * moved }));
    const after = S.funds.map((f) => {
      const out = from.find((r) => r.f === f)?.amt || 0; const inn = to.find((r) => r.f === f)?.amt || 0;
      return { f, now: (val(f) / total) * 100, after: ((val(f) - out + inn) / total) * 100, target: tg[f.id] };
    });
    return { from, to, moved, after, total };
  }

  function renderSwitch() {
    if (document.activeElement !== $('swMin')) $('swMin').value = S.swMin ?? 10000;
    document.querySelectorAll('#swSeg button').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === (S.swStrength ?? 100)));
    const w = buildSwitch();
    if (w.error) { $('switchBox').innerHTML = `<p class="warnline">${esc(t('fixTotal'))}</p>`; return; }
    if (w.min) {
      const m = w.months;
      $('switchBox').innerHTML = `<div class="switch"><b>${esc(t('swMinTitle'))}</b><p>${esc(t('swMinLine')(peso(swMin()), peso(w.need)))}</p>
        <p>${esc(m == null ? t('swMinNoPrem') : m === Infinity ? t('swMinLong') : t('swMinMonths')(m))}</p></div>`;
      return;
    }
    if (!w.from.length || !w.to.length) { $('switchBox').innerHTML = `<p class="okline">${esc(t('swNone'))}</p>`; return; }
    const cp = (v) => `<button class="cp" data-copy="${esc(v)}" title="${esc(t('copy'))}">${esc(v)}</button>`;
    $('switchBox').innerHTML = `
      <div class="sw-grid">
        <div class="sw-col">
          <div class="sw-h"><b>${esc(t('swFrom'))}</b><span class="small muted">${esc(t('swFromSub'))}</span></div>
          <table class="vtbl"><thead><tr><th>${esc(t('fund'))}</th><th class="r">${esc(t('swOut'))}</th></tr></thead><tbody>
          ${w.from.map((r) => `<tr><td><b>${esc(fullName(r.f))}</b><div class="small muted">${esc(t('swValue'))}: ${peso(val(r.f))} · ${esc(t('swUnits'))}: ${fx(r.f.units, 5)}</div><div class="small muted">≈ ${peso(r.amt)} ${esc(t('swOutAmt'))}</div></td>
            <td class="r">${r.all ? `<span class="all-tag">${esc(t('swAll'))}</span>` : `${cp(String(r.outPct))}<span class="muted"> %</span>`}</td></tr>`).join('')}
          </tbody></table>
        </div>
        <div class="sw-arrow">→</div>
        <div class="sw-col">
          <div class="sw-h"><b>${esc(t('swTo'))}</b><span class="small muted">${esc(t('swToSub'))}</span></div>
          <table class="vtbl"><thead><tr><th>${esc(t('fund'))}</th><th class="r">${esc(t('swInPct'))}</th></tr></thead><tbody>
          ${w.to.map((r) => `<tr><td><b>${esc(fullName(r.f))}</b><div class="small muted">≈ ${peso(r.amt)} ${esc(t('swInAmt'))}</div></td><td class="r">${cp(String(r.pct))}<span class="muted"> %</span></td></tr>`).join('')}
          </tbody><tfoot><tr><td class="small muted">${esc(t('swTotalMoved'))}: ≈ ${peso(w.moved)}</td><td class="r mono">100%</td></tr></tfoot></table>
        </div>
      </div>
      <div class="sw-after"><span class="small muted">${esc(t('swAfter'))}</span>
        ${w.after.map((a) => `<span class="pill">${esc(a.f.name.replace(/^PRULink\s+/i, '').replace(/\s+Fund$/i, ''))} <span class="mono">${pct(a.now, 0)} → <b class="${Math.abs(a.after - a.target) <= Math.abs(a.now - a.target) ? 'up' : ''}">${pct(a.after, 0)}</b></span> <span class="muted mono">(${esc(t('target').toLowerCase())} ${a.target}%)</span></span>`).join('')}
      </div>
      <ol class="sw-steps">${t('swSteps').map((x) => `<li>${x}</li>`).join('')}</ol>
      <p class="small muted">${esc(t('switchNote'))} ${esc(t('swAfterNote'))}</p>`;
  }

  // ---------- Live switch simulator (same steps as the PRULink Fund switch screen) ----------
  let picker = null; // 'from' | 'to' | null
  let picked = new Set();
  function sim() {
    const ids = new Set(S.funds.map((f) => f.id));
    if (!S.sim) S.sim = { from: S.funds.map((f) => f.id), out: {}, to: [], inn: {} };
    S.sim.from = S.sim.from.filter((id) => ids.has(id));
    S.sim.to = S.sim.to.filter((id) => ids.has(id) && !S.sim.from.includes(id));
    return S.sim;
  }
  const fundById = (id) => S.funds.find((f) => f.id === id);
  function simCalc() {
    const m = sim(); const min = swMin();
    const total = S.funds.reduce((a, f) => a + val(f), 0);
    const from = m.from.map((id) => { const f = fundById(id); const p = num(m.out[id]); const amt = p ? (Math.min(100, Math.max(0, p)) / 100) * val(f) : 0; return { f, p, amt, bad: p != null && (p < 0 || p > 100), low: p > 0 && amt < min }; });
    const moved = from.reduce((a, r) => a + r.amt, 0);
    const to = m.to.map((id) => { const f = fundById(id); const p = num(m.inn[id]) || 0; return { f, p, amt: (p / 100) * moved }; });
    const tsum = to.reduce((a, r) => a + r.p, 0);
    const errs = [];
    if (from.some((r) => r.bad)) errs.push(t('simBad'));
    if (from.some((r) => r.low)) errs.push(t('simErrMin')(peso(min)));
    if (!moved) errs.push(t('simEnter'));
    else if (!to.length) errs.push(t('simErrTo'));
    else if (Math.abs(tsum - 100) > 0.001) errs.push(t('simErrSum')(+(100 - tsum).toFixed(2)));
    const tg = targets();
    const after = S.funds.map((f) => {
      const out = from.find((r) => r.f === f)?.amt || 0; const inn = to.find((r) => r.f === f)?.amt || 0;
      return { f, now: total ? (val(f) / total) * 100 : 0, after: total ? ((val(f) - out + inn) / total) * 100 : 0, target: tg[f.id] ?? 0 };
    });
    return { from, to, moved, tsum, errs, after };
  }

  // ---------- "What to do in your PRULife account" (picks the action, then exact steps) ----------
  function todoHtml() {
    const cp = (v) => `<button class="cp" data-copy="${esc(v)}" title="${esc(t('copy'))}">${esc(v)}</button>`;
    const code = (f) => known(f.name)?.code || f.name;
    const step = (html) => `<li><label><input type="checkbox" class="todo-chk"/> <span>${html}</span></label></li>`;
    const fundList = (rows) => `<div class="todo-funds">${rows.map(([f, v]) => `<div><span>${esc(fullName(f))}</span>${v === 'All' ? `<span class="all-tag">${esc(t('swAll'))}</span>` : `<span>${cp(String(v))} %</span>`}</div>`).join('')}</div>`;
    const p = buildPlan();
    const w = buildSwitch();
    // Premium allocation to enter: this month's plan if the premium is known, otherwise the target split.
    const allocRows = p.rows ? p.rows.map((r) => [r.f, r.pct]) : S.funds.map((f) => [f, p.tg?.[f.id] ?? 0]);
    const cur = S.curAlloc ? S.funds.map((f) => [f, S.curAlloc[known(f.name)?.key] ?? 0]) : null;
    const nowLine = cur ? `<div class="small todo-now">${esc(t('tdAllocNow'))} <b>${cur.filter(([, v]) => v > 0).map(([f, v]) => `${esc(known(f.name)?.code || f.name)} ${+v}%`).join(', ')}</b> → ${esc(t('tdAllocTo'))}</div>` : '';
    const same = cur && allocRows.every(([f, v]) => Math.abs((cur.find(([g]) => g === f)?.[1] ?? 0) - v) < 0.5);
    const allocStep = same ? step(t('tdAllocSame')) : step(`${t('tdAllocOpen')}${nowLine}${fundList(allocRows)}${p.rows ? '' : `<div class="small warnline">${esc(t('tdNoPremium'))}</div>`}`);
    if (w.error) return `<div class="todo"><p class="warnline">${esc(t('fixTotal'))}</p></div>`;

    if (!w.min && w.from?.length && w.to?.length) {
      const keep = S.funds.filter((f) => !w.from.some((r) => r.f === f));
      const tgRows = S.funds.map((f) => [f, p.tg?.[f.id] ?? targets()[f.id]]);
      return `<div class="todo go"><div class="todo-h">🔁 ${esc(t('tdSwitchTitle'))}</div><p class="small muted">${esc(t('tdSwitchWhy')(peso(w.moved)))}</p><ol>
        ${step(t('tdOpenSwitch'))}
        ${step(`${t('tdTrash')} <b>${keep.map((f) => esc(code(f))).join(', ')}</b>`)}
        ${step(`${t('tdFromEnter')}${fundList(w.from.map((r) => [r.f, r.all ? 'All' : r.outPct]))}`)}
        ${step(`${t('tdToEnter')}${fundList(w.to.map((r) => [r.f, r.pct]))}`)}
        ${step(t('tdCheckTotal')(peso(w.moved)))}
        ${step(`${t('tdThenAlloc')}${fundList(tgRows)}`)}
      </ol></div>`;
    }
    if (w.min) {
      return `<div class="todo"><div class="todo-h">✅ ${esc(t('tdNoSwitchTitle'))}</div><p class="small muted">${esc(t('tdNoSwitchWhy')(peso(swMin()), peso(w.need)))}${w.months != null && w.months !== Infinity ? ' ' + esc(t('tdMonths')(w.months)) : ''}</p><ol>
        ${step(t('tdCancelSwitch'))}
        ${allocStep}
        ${step(t('tdSubmit'))}
        ${step(t('tdNextMonth'))}
      </ol><p class="small muted">${esc(t('tdWhenSwitch')(peso(swMin())))}</p></div>`;
    }
    return `<div class="todo"><div class="todo-h">👍 ${esc(t('tdOkTitle'))}</div><ol>${allocStep}${step(t('tdNextMonth'))}</ol></div>`;
  }

  function renderSim() {
    const m = sim();
    const inFrom = new Set(m.from); const inTo = new Set(m.to);
    const pickList = picker === 'from' ? S.funds.filter((f) => !inFrom.has(f.id) && !inTo.has(f.id)) : S.funds.filter((f) => !inFrom.has(f.id) && !inTo.has(f.id));
    const pickerHtml = picker ? `<div class="sim-pick"><b>${esc(picker === 'from' ? t('simFrom') : t('simSelectTitle'))}</b>
      ${pickList.length ? pickList.map((f) => `<label><input type="checkbox" data-pick="${f.id}" ${picked.has(f.id) ? 'checked' : ''}/> ${esc(fullName(f))} <span class="muted small">${peso(val(f))}</span></label>`).join('') : `<p class="small muted">${esc(picker === 'to' && S.funds.length ? t('simToNone') : t('simNoMore'))}</p>`}
      <div class="vrow"><span class="small muted">${esc(t('simSelected'))} (${picked.size}/${pickList.length})</span><span class="sp"></span><button class="btn" data-sim="pickCancel">${esc(t('simCancel'))}</button><button class="btn sim-primary" data-sim="pickOk" ${picked.size ? '' : 'disabled'}>${esc(t('simConfirm'))}</button></div></div>` : '';
    const w = buildSwitch();
    const canUse = !w.error && !w.min && w.from?.length && w.to?.length;
    $('simBox').innerHTML = `
      <div class="todo-wrap"><div class="todo-title">${esc(t('tdTitle'))}</div>${todoHtml()}</div>
      <div class="sim-top"><b>${esc(t('simTitle'))}</b><span class="small muted">${esc(t('simHelp'))}</span><span class="sp"></span>
        <button class="btn" data-sim="use" ${canUse ? '' : 'disabled'} title="${canUse ? '' : esc(t('simUseNone'))}">${esc(t('simUse'))}</button>
        <button class="btn" data-sim="clear">${esc(t('simClear'))}</button></div>
      <div class="sw-grid">
        <div class="sw-col">
          <div class="sim-h"><div class="sw-h"><b>${esc(t('simFrom'))}</b><span class="muted">${esc(t('simFromSub'))}</span></div><button class="btn pill-btn" data-sim="addFrom">+ ${esc(t('addFunds'))}</button></div>
          <div id="simErrFrom"></div>
          <table class="vtbl"><thead><tr><th>${esc(t('fund'))}</th><th class="r">${esc(t('swOut'))}</th></tr></thead><tbody>
          ${m.from.map((id) => { const f = fundById(id); return `<tr><td><button class="x" data-sim="rmFrom" data-id="${id}" title="${esc(t('del'))}">🗑</button> <b>${esc(fullName(f))}</b>
            <div class="small muted sim-indent">${esc(t('swValue'))}: ${peso(val(f))}<br>${esc(t('swUnits'))}: ${fx(f.units, 5)}</div></td>
            <td class="r"><div class="sim-in"><input class="vin" data-sim-out="${id}" inputmode="decimal" placeholder="${esc(t('simEnterPh'))}" value="${esc(m.out[id] ?? '')}"/><span>%</span><button data-sim="all" data-id="${id}">${esc(t('swAll'))}</button></div><div class="small sim-amt" id="so-${id}"></div></td></tr>`; }).join('')}
          </tbody></table>
          ${picker === 'from' ? pickerHtml : ''}
        </div>
        <div class="sw-arrow">→</div>
        <div class="sw-col">
          ${m.to.length ? `
          <div class="sim-h"><div class="sw-h"><b>${esc(t('simTo'))}</b><span class="small muted">${esc(t('simToSub'))}</span></div><button class="btn pill-btn" data-sim="addTo">+ ${esc(t('addFunds'))}</button></div>
          <table class="vtbl"><thead><tr><th>${esc(t('fund'))}</th><th class="r">${esc(t('swInPct'))}</th></tr></thead><tbody>
          ${m.to.map((id) => { const f = fundById(id); return `<tr><td><button class="x" data-sim="rmTo" data-id="${id}" title="${esc(t('del'))}">🗑</button> <b>${esc(fullName(f))}</b></td>
            <td class="r"><div class="sim-in narrow"><input class="vin" data-sim-in="${id}" inputmode="decimal" placeholder="0" value="${esc(m.inn[id] ?? '')}"/><span>%</span></div><div class="small sim-amt" id="si-${id}"></div></td></tr>`; }).join('')}
          </tbody></table>
          <div class="al-total"><b id="simTot"></b><span class="small muted" id="simRem"></span></div>`
          : (picker === 'to' ? '' : `<div class="sim-empty"><p>${esc(t('simSelectTitle'))}</p><button class="btn sim-primary" data-sim="addTo">${esc(t('simSelect'))}</button></div>`)}
          ${picker === 'to' ? pickerHtml : ''}
        </div>
      </div>
      <div class="sim-foot">${esc(t('simTotal'))}: <b id="simVal"></b></div>
      <div id="simMsgs"></div>
      <div id="simAfter" class="sim-after"></div>`;
    simUpdate();
  }

  // Updates only the computed numbers, so typing in a box keeps its focus.
  function simUpdate() {
    if (!$('simBox').firstChild) return;
    const c = simCalc();
    c.from.forEach((r) => {
      const el = $(`so-${r.f.id}`); if (!el) return;
      el.textContent = r.amt ? `≈ ${peso(r.amt)}` : '';
      el.classList.toggle('down', r.low || r.bad);
      document.querySelector(`[data-sim-out="${r.f.id}"]`)?.classList.toggle('err', r.low || r.bad);
    });
    c.to.forEach((r) => { const el = $(`si-${r.f.id}`); if (el) el.textContent = r.amt ? `≈ ${peso(r.amt)}` : ''; });
    if ($('simTot')) { $('simTot').textContent = `${+c.tsum.toFixed(2)}%`; $('simTot').className = Math.abs(c.tsum - 100) < 0.001 ? 'up' : 'down'; $('simRem').textContent = `${t('simRemainder')} ${+(100 - c.tsum).toFixed(2)}%`; }
    $('simVal').textContent = peso(c.moved);
    const min = c.errs.find((e) => e === t('simErrMin')(peso(swMin())));
    $('simErrFrom').innerHTML = min ? `<div class="sim-err">⚠ ${esc(min)}</div>` : '';
    const fee = c.moved * 0.01;
    $('simMsgs').innerHTML = c.errs.length
      ? c.errs.filter((e) => e !== min).map((e) => `<p class="warnline">⚠ ${esc(e)}</p>`).join('')
      : (() => {
        // The app may accept it and it can still be a bad idea: flag a fund that ends up far from its target.
        const worst = c.after.map((a) => ({ a, d: Math.abs(a.after - a.target) - Math.abs(a.now - a.target) })).sort((x, y) => y.d - x.d)[0];
        const warn = worst && worst.d > 5 && Math.abs(worst.a.after - worst.a.target) > 8;
        return `<p class="okline">✓ ${esc(t('simOk'))}</p>${warn ? `<p class="warnline">⚠ ${esc(t('simFar')(worst.a.f.name.replace(/^PRULinks+/i, ''), pct(worst.a.after, 0), worst.a.target + '%'))}</p>` : ''}<p class="small muted">${esc(t('simFee')(peso(fee)))}</p>`;
      })();
    $('simAfter').innerHTML = c.moved ? `<div class="sw-h"><b>${esc(t('simAfter'))}</b></div>` + c.after.map((a) => {
      const better = Math.abs(a.after - a.target) <= Math.abs(a.now - a.target) + 0.05;
      return `<div class="al-bar"><div class="al-bar-h"><span>${esc(a.f.name.replace(/^PRULink\s+/i, '').replace(/\s+Fund$/i, ''))}</span><span class="mono small">${pct(a.now, 0)} → <b class="${better ? 'up' : 'down'}">${pct(a.after, 0)}</b> <span class="muted">(${esc(t('target').toLowerCase())} ${a.target}%)</span></span></div>
        <div class="al-track"><i class="${better ? '' : 'bad'}" style="width:${Math.min(100, Math.max(0, a.after))}%"></i><em style="left:${Math.min(100, a.target)}%"></em></div></div>`;
    }).join('') : '';
  }

  function render() { renderStats(); renderHoldings(); renderPlan(); renderSwitch(); renderSim(); renderMood(); renderHistory(); }

  // ---------- Paste from app ----------
  function readPaste(full) {
    // Holdings come before "Premium allocation"; the allocation itself comes after it.
    const cut = full.toLowerCase().indexOf('premium allocation');
    const text = cut >= 0 ? full.slice(0, cut) : full;
    if (cut >= 0) {
      const alloc = {};
      const re = /([a-z][a-z .]*?fund)\s*(?:\[([a-z]{3,5})\])?\s*(\d+(?:\.\d+)?)\s*%/gi;
      let m;
      while ((m = re.exec(full.slice(cut + 18)))) {
        const c = CATALOG.find((x) => m[2] && x.code === m[2].toUpperCase()) || known(m[1]);
        if (c) alloc[c.key] = parseFloat(m[3]);
      }
      if (Object.keys(alloc).length) S.curAlloc = alloc;
    }
    const low = text.toLowerCase();
    const hits = [];
    for (const c of CATALOG) {
      let from = 0; let at;
      while ((at = low.indexOf(c.key, from)) >= 0) {
        if (!hits.some((h) => at >= h.at && at < h.at + h.len)) hits.push({ at, len: c.key.length, c });
        from = at + c.key.length;
      }
    }
    hits.sort((a, b) => a.at - b.at);
    let n = 0;
    hits.forEach((h, i) => {
      const seg = text.slice(h.at + h.len, hits[i + 1]?.at ?? text.length);
      const nums = (seg.match(/\d[\d,]*\.\d+/g) || []).map((x) => num(x));
      if (nums.length < 2) return;
      const [units, price] = nums;
      let f = S.funds.find((x) => known(x.name) === h.c);
      if (!f) { f = { id: `f${Date.now()}${i}`, name: h.c.name, cat: h.c.cat }; S.funds.push(f); }
      f.units = units; f.price = price; n++;
    });
    const d = text.match(/(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{4})/i);
    if (d) {
      const m = 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(d[2].toLowerCase()) / 3 + 1;
      S.asOf = `${d[3]}-${String(m).padStart(2, '0')}-${d[1].padStart(2, '0')}`;
    }
    return n;
  }

  // ---------- Events ----------
  $('langSeg').onclick = (e) => { const v = e.target.dataset?.v; if (!v) return; lang = v; localStorage.setItem('sg:lang', v); renderStatic(); render(); };
  $('profileSeg').onclick = (e) => {
    const v = e.target.dataset?.v; if (!v) return;
    if (v === 'custom' && S.profile !== 'custom') S.targets = targets(); // start from the current targets
    S.profile = v; save(); render();
  };
  $('stepSeg').onclick = (e) => { const v = Number(e.target.dataset?.v); if (!v) return; S.step = v; save(); renderPlan(); renderSwitch(); };
  $('swMin').oninput = () => { S.swMin = $('swMin').value; save(); renderPlan(); renderSwitch(); simUpdate(); };
  $('simBox').addEventListener('input', (e) => {
    const m = sim();
    if (e.target.dataset.simOut) m.out[e.target.dataset.simOut] = e.target.value;
    else if (e.target.dataset.simIn) m.inn[e.target.dataset.simIn] = e.target.value;
    else return;
    save(); simUpdate();
  });
  $('simBox').addEventListener('change', (e) => {
    const id = e.target.dataset.pick; if (!id) return;
    e.target.checked ? picked.add(id) : picked.delete(id); renderSim();
  });
  $('simBox').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sim]'); if (!b) return;
    const m = sim(); const id = b.dataset.id;
    switch (b.dataset.sim) {
      case 'all': m.out[id] = '100'; break;
      case 'rmFrom': m.from = m.from.filter((x) => x !== id); delete m.out[id]; break;
      case 'rmTo': m.to = m.to.filter((x) => x !== id); delete m.inn[id]; break;
      case 'addFrom': picker = 'from'; picked = new Set(); break;
      case 'addTo': picker = 'to'; picked = new Set(); break;
      case 'pickCancel': picker = null; break;
      case 'pickOk':
        if (picker === 'from') m.from.push(...picked); else m.to.push(...picked);
        picker = null; break;
      case 'clear': S.sim = null; picker = null; break;
      case 'use': {
        const w = buildSwitch(); if (w.error || w.min || !w.from?.length) return;
        S.sim = { from: w.from.map((r) => r.f.id), out: Object.fromEntries(w.from.map((r) => [r.f.id, String(r.all ? 100 : r.outPct)])), to: w.to.map((r) => r.f.id), inn: Object.fromEntries(w.to.map((r) => [r.f.id, String(r.pct)])) };
        picker = null; break;
      }
      default: return;
    }
    save(); renderSim();
  });
  $('swSeg').onclick = (e) => { const v = Number(e.target.dataset?.v); if (!v) return; S.swStrength = v; save(); renderSwitch(); };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-copy]'); if (!b) return;
    navigator.clipboard?.writeText(b.dataset.copy).then(() => { b.classList.add('ok'); setTimeout(() => b.classList.remove('ok'), 1200); });
  });
  $('premium').oninput = () => { S.premium = $('premium').value; save(); renderPlan(); renderSwitch(); };
  $('paid').oninput = () => { S.paid = $('paid').value; save(); renderStats(); };
  $('tilt').onchange = () => { S.tilt = $('tilt').checked; save(); renderPlan(); renderSwitch(); };
  $('asOf').onchange = () => { S.asOf = $('asOf').value; save(); render(); };

  $('holdTbl').addEventListener('change', (e) => {
    const k = e.target.dataset.k; const id = e.target.closest('tr')?.dataset.id;
    const f = S.funds.find((x) => x.id === id); if (!f || !k) return;
    if (k === 'cat') f.cat = e.target.value;
    else if (k === 'target') S.targets[id] = num(e.target.value) ?? 0;
    else f[k] = num(e.target.value);
    save(); render();
  });
  $('holdTbl').addEventListener('click', (e) => {
    if (e.target.dataset.k !== 'del') return;
    const id = e.target.closest('tr').dataset.id;
    const f = S.funds.find((x) => x.id === id);
    if (!confirm(`${t('del')}: ${f.name}?`)) return;
    S.funds = S.funds.filter((x) => x.id !== id); delete S.targets[id];
    save(); render();
  });
  $('addBtn').onclick = () => {
    const v = $('addSel').value;
    let name; let cat;
    if (v === 'other') { name = prompt(t('fund')); if (!name) return; cat = known(name)?.cat || 'phStock'; } else ({ name, cat } = CATALOG[Number(v)]);
    S.funds.push({ id: `f${Date.now()}`, name, cat, units: 0, price: 0 });
    save(); render();
  };
  $('pasteBtn').onclick = () => { $('pasteBox').hidden = !$('pasteBox').hidden; };
  $('pasteGo').onclick = () => {
    const n = readPaste($('pasteText').value);
    $('pasteMsg').textContent = n ? t('pasteOk')(n) : t('pasteNone');
    if (n) { save(); render(); }
  };
  $('saveBtn').onclick = () => {
    const p = buildPlan();
    const extra = p.rows ? { premium: p.P, alloc: p.rows.filter((r) => r.pct > 0).map((r) => `${r.f.name.replace(/^PRULink\s+/i, '').replace(/\s+Fund$/i, '')} ${r.pct}%`).join(', ') } : {};
    S.history = S.history.filter((h) => h.date !== S.asOf);
    S.history.push(snapshot(S, extra));
    save(); render();
    $('saveBtn').textContent = t('saved'); setTimeout(() => { $('saveBtn').textContent = t('saveMonth'); }, 1500);
  };
  $('histTbl').addEventListener('click', (e) => {
    const d = e.target.dataset.date; if (!d) return;
    if (!confirm(`${t('del')}: ${d}?`)) return;
    S.history = S.history.filter((h) => h.date !== d); save(); render();
  });

  renderStatic();
  render();
  fetch('/api/vul/market').then((r) => (r.ok ? r.json() : Promise.reject())).then((m) => { market = m; render(); }).catch(() => { market = 'error'; renderMood(); });
})();
