import { describe, expect, it } from "vitest";
import { suggestTemplate } from "../lib/template-suggest";
import { buildContractDocument, type Values } from "../lib/templates";

const suggest = (text: string) => suggestTemplate(text)?.templateId ?? null;

// 全部虛構。欄位刻意放一些「別種合約」的字，例如勞動契約的職務寫設計、催款的緣由寫承攬。
const PARTIES = { party_a_name: "晴川小舖有限公司", party_b_name: "林測試", party_a_address: "測試市範例路 1 號", party_b_address: "測試市範例路 2 號" };
const TEMPLATE_VALUES: Record<string, Values> = {
  freelance: { scope: "購物網站設計與開發", deliverable: "網站原始碼與設計稿", deadline: "2027/03/31", amount: "120000", milestones: "簽約 30%、驗收通過 70%", interest_rate: "5", acceptance_days: "7", fix_days: "10", warranty_months: "6", change_reply_days: "5", penalty_cap_pct: "20", fm_days: "30", cure_days: "14", ip_owner: "a", penalty_rate: "0.1", court: "臺灣臺北地方法院" },
  nda: { purpose: "評估共同開發點餐系統", term_years: "3", penalty: "500000" },
  loan: { amount: "300000", rate: "5", term_months: "12", repay_day: "5" },
  consign: { task: "代為辦理商標註冊申請", fee: "12000", term: "2027/01/01 - 2027/06/30" },
  employ: { position: "網站設計與程式開發", start_date: "2027/01/04", salary: "50000", work_hours: "8" },
  lease: { address: "測試市範例路 3 號 2 樓", rent: "25000", deposit: "50000", term: "2027/01/01 - 2027/12/31" },
  sale: { item: "二手咖啡機一台", price: "45000", delivery: "於買受人店面交付" },
  dunning: { contract_subject: "2026/03/01 簽訂之承攬契約第三條報酬", original_due_date: "2026/04/30", amount_owed: "80000", interest_rate: "5", grace_days: "7" },
  "cert-mail": { subject: "請於收文 10 日內給付承攬報酬新臺幣 12 萬元", facts: "雙方於 2026/03/01 簽訂承攬契約，已完成驗收，尾款仍未給付。", request: "給付尾款新臺幣 12 萬元", deadline_days: "10" },
};

function templateText(id: string, withTitle: boolean): string {
  const doc = buildContractDocument(id, { ...PARTIES, ...TEMPLATE_VALUES[id] });
  const clauses = doc.clauses.map((c) => `第 ${c.n} 條　${c.title}\n${c.body}`);
  return [...(withTitle ? [doc.title] : []), ...clauses].join("\n\n");
}

describe("範本產生的完整合約", () => {
  it("承攬範本產生的完整合約，推薦的是承攬，不是買賣", () => {
    expect(suggest(templateText("freelance", true))).toBe("freelance");
  });

  it.each(Object.keys(TEMPLATE_VALUES))("%s：標題加條文，推薦自己", (id) => {
    expect(suggest(templateText(id, true))).toBe(id);
  });

  it.each(Object.keys(TEMPLATE_VALUES))("%s：拿掉標題只剩條文", (id) => {
    const allowed = id === "dunning" || id === "cert-mail" ? [id, null] : [id];
    expect(allowed).toContain(suggest(templateText(id, false)));
  });

  it.each(["a", "b", "shared"])("承攬範本的智慧財產歸屬選 %s 都推薦承攬", (ip_owner) => {
    const doc = buildContractDocument("freelance", { ...PARTIES, ...TEMPLATE_VALUES.freelance, ip_owner });
    expect(suggest(doc.clauses.map((c) => c.body).join("\n"))).toBe("freelance");
  });
});

const LONG_NDA_CLAUSE =
  "保密條款：雙方對於因本契約知悉之機密資訊、營業秘密負保密義務，非經他方書面同意不得對外揭露；機密資訊包括客戶資料，保密義務於契約終止後三年仍有效。";

describe("現況實測推薦錯的五段文字", () => {
  it.each([
    ["網站設計委託契約", "freelance", `網站設計委託契約\n甲方委託乙方設計公司形象網站，費用新臺幣 80,000 元。\n乙方應於 30 日內交付網站。\n${LONG_NDA_CLAUSE}`],
    ["品牌識別設計承攬", "freelance", `承攬契約書\n甲方委託乙方進行品牌識別設計，報酬新臺幣 60,000 元。\n${LONG_NDA_CLAUSE}`],
    ["聘僱契約", "employ", `聘僱契約\n甲方聘僱乙方擔任行銷專員，月薪新臺幣五萬元。\n${LONG_NDA_CLAUSE}`],
    ["室內裝修", "freelance", "室內裝修工程承攬合約\n工程總價新臺幣 600,000 元。乙方應於 60 日內完工並交付甲方，並負瑕疵擔保責任。"],
    ["形象照拍攝", "freelance", "甲方委託乙方拍攝形象照 20 張並修圖，費用 15000 元，7 天內交件，尾款於收到照片後付清"],
  ])("%s", (_name, expected, text) => {
    expect(suggest(text)).toBe(expected);
  });
});

// 規則定案前就先寫好的題目，沒有拿來挑關鍵字。答不出來的標 knownMiss（目前回 null），不改題目。
const HOLDOUT: { name: string; expected: string | null; knownMiss?: true; text: string }[] = [
  { name: "車位出租", expected: "lease", text: "停車位租賃契約書\n中華民國 116 年 1 月 5 日\n一、甲方將測試市範例路 10 號地下二樓 35 號平面車位出租予乙方停放自用小客車。\n二、每月租金 3,500 元，於每月 1 日前轉帳，乙方並交付遙控器押金 1,000 元。\n三、乙方不得將車位轉租他人，亦不得堆放雜物。" },
  { name: "二手車買賣，有貸款清償條款", expected: "sale", text: "中古汽車買賣合約書\n第一條 賣方陳範例將 2019 年份自用小客車一輛售予買方張測試，總價 38 萬元。\n第二條 本車尚有銀行貸款未清償，賣方應於過戶前以買方給付之款項清償貸款本金與利息，並塗銷動產擔保；貸款未清償前買方得拒付尾款。\n第三條 交車前之罰單、稅金由賣方負擔。" },
  { name: "公司登記代辦", expected: "consign", text: "委託代辦契約\n立約人：樹蛙工作室籌備處（甲方）、範例記帳士事務所（乙方）\n一、甲方委託乙方代辦公司設立登記、營業登記及銀行開戶所需文件。\n二、代辦費用 8,000 元，政府規費由甲方另行負擔。\n三、乙方應妥善保管甲方提供之身分證件影本，辦理完畢後返還，並對甲方資料保密。" },
  { name: "家教", expected: "consign", knownMiss: true, text: "家教約定書\n一、甲方請乙方教授其子國中數學，每週二、四晚上七點至九點，於甲方住處上課。\n二、鐘點費每小時 700 元，每月月底結算。\n三、任一方要停課，應於一週前告知對方。" },
  { name: "網站維護", expected: "freelance", text: "網站維護合約\n甲方：青石茶行　乙方：小浪數位工作室\n1. 乙方每月為甲方官網更新套件、備份資料並排除故障，每月維護費 5,000 元。\n2. 網站異常時，乙方應於 24 小時內回應。\n3. 維護期間一年，期滿得續約。" },
  { name: "活動攝影", expected: "freelance", text: "活動攝影服務合約書\n一、乙方於 116 年 3 月 8 日為甲方年會提供平面攝影與精華影片剪輯。\n二、費用共 22,000 元，訂金三成，其餘於交付成品後七日內付清。\n三、照片著作財產權歸甲方，乙方得作為作品集展示。" },
  { name: "店面裝潢，沒有標題", expected: "freelance", text: "業主周範例（甲方）與大樹工程行（乙方）約定如下：\n一、乙方負責甲方店面之木作、水電及油漆，材料由乙方提供，連工帶料 45 萬元。\n二、開工付三成，木作完成付四成，驗收後付尾款。\n三、完工後保固一年，非人為損壞由乙方免費修復。" },
  { name: "親友借據", expected: "loan", text: "借據\n本人李測試因家中急用，今向表哥王範例借得新臺幣拾伍萬元整，已當場點收現金無誤。\n約定自下個月起每月 10 日歸還 5,000 元，不計利息，至還清為止。\n恐口說無憑，特立此據。" },
  { name: "單純保密", expected: "nda", text: "保密切結書\n本人因參觀晴川食品廠之生產線，同意遵守下列事項：\n一、參觀期間所知悉之配方、製程及設備配置，均不得拍照、錄影或告知他人。\n二、違反前項約定者，願賠償貴公司因此所受之損失。" },
  { name: "兼職雇用", expected: "employ", text: "兼職人員雇用合約\n一、甲方雇用乙方擔任門市假日工讀，負責收銀與補貨，時薪 210 元。\n二、上班時間為週六、週日上午十時至下午六時，中間休息一小時。\n三、甲方依法為乙方投保勞保，並提繳勞工退休金。\n四、乙方不得將門市之進貨成本等營業秘密洩漏予他人，離職後亦同。" },
  { name: "承攬暨保密契約", expected: "freelance", text: "承攬暨保密契約\n甲方：北辰測試股份有限公司\n乙方：吳範例\n一、乙方為甲方撰寫內部系統操作手冊，酬金 30,000 元。\n二、乙方對甲方提供之一切機密資訊負保密義務，不得揭露予第三人。\n三、保密義務不因契約終止而消滅；乙方並應要求協力人員遵守同等之保密義務。" },
  { name: "合作意向書", expected: null, text: "合作意向書\n甲乙雙方擬共同開發寵物用品品牌，為進一步洽談，先行簽立本意向書：\n一、甲方規劃提供產品設計，乙方規劃提供銷售通路。\n二、洽談期間取得之對方機密資訊應予保密，不得揭露。\n三、本意向書除保密約定外，不具法律拘束力，具體內容以日後正式契約為準。" },
  { name: "插畫委託，沒有標題", expected: "freelance", text: "甲方想請乙方畫五張童書插畫，每張 4,000 元。草稿可以修改兩次，第三次起每次加收 500 元。乙方在 5 月底前交件，甲方確認後三天內匯款。插畫的著作權歸甲方。" },
  { name: "套房出租，口語", expected: "lease", text: "房東黃範例把學府路的套房租給房客趙測試，每個月 9,000 元，水電另計。押金兩個月，退租時沒有損壞就退還。未經房東同意不可以養寵物或重新裝潢。" },
  { name: "工程師勞動契約，有智財與保密", expected: "employ", text: "晴川軟體有限公司\n勞動契約書\n第一條 乙方擔任軟體開發工程師，負責專案設計、開發與測試，月薪 62,000 元，試用期三個月。\n第二條 乙方於職務上完成之著作，以甲方為著作人，專案程式碼之智慧財產權歸甲方。\n第三條 乙方對甲方之營業秘密及客戶機密負保密義務，離職後二年內仍須保密。" },
  { name: "朋友間催款", expected: "dunning", text: "催繳通知\n何先生您好：\n您於去年 8 月委託本店製作招牌，工程已完工並驗收，尾款 18,000 元原定 9 月底付清，至今仍積欠未付。\n請於收到本通知後十日內付款，逾期本店將向法院聲請支付命令。" },
];

describe("另外寫的合約開頭", () => {
  it.each(HOLDOUT)("$name", ({ expected, knownMiss, text }) => {
    expect(suggest(text)).toBe(knownMiss ? null : expected);
  });
});

describe("標題與不推薦的規則", () => {
  it.each([
    ["字間全形空白與空行", "freelance", "\n\n　　承　攬　契　約　書\n\n立契約書人"],
    ["日期在前、標題分兩行", "lease", "中華民國 116 年 1 月 1 日\n房屋租賃\n契約書\n甲方出租"],
    ["公司名稱裡的租賃不是標題", "freelance", "大大租賃有限公司　承攬契約書\n甲方：大大租賃有限公司"],
    ["法律名稱優先於工作內容", "sale", "工程材料買賣契約書\n甲方向乙方購買鋼筋"],
    ["職務寫裝修驗收仍是勞動", "employ", "勞動契約\n乙方負責裝修工程施工、驗收、保固與尾款請款。月薪四萬元"],
    ["承租人自行裝潢仍是租賃", "lease", "承租人向房東承租店面，月租金 3 萬元，得自行裝潢施工，工程完工後應報房東驗收，押金 6 萬元。"],
    ["委託設計不是委任", "freelance", "甲方委託乙方設計商標，完稿後驗收，付清尾款。"],
    ["使用借貸沒有範本", null, "使用借貸契約\n甲方將車輛無償借予乙方使用，借貸期間一年。"],
    ["只中一個字", null, "雙方應保密。"],
    ["只有各種合約都有的字", null, "交付後負瑕疵擔保責任，並於交付時開發票。"],
    ["保密目的寫委外設計開發，仍是保密", "nda", "雙方為評估設計與開發專案而洽談，交付之機密資訊應予保密，不得揭露；其智慧財產權仍歸原權利人。"],
    ["兩種一樣高", null, "勞工向公司借款，勞工應返還借款。"],
    ["前言提到備忘錄，標題是網站設計", "freelance", "網站設計委託契約\n雙方依先前合作備忘錄，約定由乙方設計網站，驗收後支付尾款，並提供保固一年。"],
    ["標題是網站設計，另有保密協議", "freelance", "網站設計委託契約\n雙方已有保密協議，乙方設計網站，驗收後支付尾款。"],
    ["標題認不出來，前言依備忘錄", "freelance", "合約書\n雙方依 3 月 1 日合作備忘錄，約定由乙方設計網站，驗收後支付尾款，並提供保固一年。"],
    ["設計契約暨保密協議，用前面的", "freelance", "網站設計契約暨保密協議\n乙方為甲方設計網站。"],
    ["工作內容的意向書仍不推薦", null, "網站開發合作意向書\n乙方設計網站，驗收後付尾款。"],
    ["無償借車不是借錢", null, "甲方將自用汽車無償借予借用人乙方使用，借用人乙方應於一個月後返還原車，不得轉借他人。"],
    ["借相機不是借錢", null, "貸與人將價值 30,000 元之相機借給借用人，借用人借得相機後應妥善保管，損壞應賠償 30,000 元。"],
    ["沒寫借款但借的是錢", "loan", "貸與人貸與借用人 100,000 元，借用人應於一年後返還。"],
  ])("%s", (_name, expected, text) => {
    expect(suggest(text)).toBe(expected);
  });

  it("提到別份承攬契約的催款信，不會因此推薦承攬", () => {
    expect(suggest("台端前於 3 月簽訂之承攬契約，尾款尚欠 5 萬元，特此催告，請於寬限期內付清。")).toBe("dunning");
  });

  it("很長的保密條款不會蓋過沒有標題的承攬", () => {
    expect(suggest(`甲方委託乙方製作招牌，驗收後付尾款，保固一年。\n${LONG_NDA_CLAUSE.repeat(5)}`)).toBe("freelance");
  });

  it("reasonMatches 是「關鍵字 × 次數」", () => {
    expect(suggestTemplate("承攬契約書\n驗收後付尾款")?.reasonMatches).toEqual(["標題「承攬契約」 × 1", "承攬 × 1", "驗收 × 2"]);
  });
});
