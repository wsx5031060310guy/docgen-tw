// 借貸還款方式、四種契約的管轄法院、買賣瑕疵期限，以及四個說明頁的法條文字。
// 人名、公司、地址都是虛構；資料庫與簽名儲存全部是假的。
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  created: [] as { values: Record<string, string>; content: string }[],
  milestones: [] as { title: string; amount: number | null; dueDate: Date }[],
}));
vi.mock("@/components/TopNav", () => ({ TopNav: () => null }));
vi.mock("@/components/Footer", () => ({ Footer: () => null }));
vi.mock("@/lib/prisma", () => ({
  prisma: { milestone: { createMany: async ({ data }: { data: typeof fake.milestones }) => { fake.milestones.push(...data); } } },
}));
vi.mock("@/lib/contract-store", () => ({
  createContract: async (input: (typeof fake.created)[number]) => {
    fake.created.push(input);
    return { id: "demo", signingToken: "fake", signingStatus: "AWAITING_RECIPIENT" };
  },
}));
vi.mock("@/lib/services/signing_service", () => ({
  persistSignaturePng: async () => ({ url: "/fake/sig", filename: "fake.png", sha256: "fakehash" }),
}));
vi.mock("@/lib/api-keys", () => ({ resolveBearer: async () => ({ uid: "tester", keyId: "key" }) }));
vi.mock("@/lib/billing", () => ({
  getBillingStatus: async () => ({ plan: "PRO", quotaExceeded: false, usedThisMonth: 0 }),
  incrementUsage: async () => {},
}));

import { POST as createPublic } from "@/app/api/v1/contracts/route";
import TemplateLandingPage from "@/app/templates/[id]/page";
import { TEMPLATE_COPY_EN } from "@/lib/i18n/template-copy-en";
import { getEnglishTemplateField, getEnglishTemplateOption } from "@/lib/i18n/template-fields-en";
import { parseMilestonesFromValues } from "@/lib/milestone-parser";
import { renderContractPdf } from "@/lib/pdf/render";
import * as wrap from "@/lib/pdf/wrap";
import { runRiskCheck } from "@/lib/risk-rules";
import { buildContractDocument, getTemplate, TEMPLATES, type Values } from "@/lib/templates";

vi.setConfig({ testTimeout: 15_000 });

// OLD_VALUES＝這次改動以前的欄位值。OLD_FULL＝改動前的程式用它產生的條文（條號|標題|內文|法條，第 0 筆是契約名稱）。
// OLD_BLANK／OLD_BLANK_MARKED＝只填必填、沒帶／有帶 omit_blank 時，跟 OLD_FULL 不同的那幾條。
// 舊合約每次下載都重新產生條文，這裡的字不可以跟著範本改。
const OLD_VALUES: Record<string, Values> = {
  "freelance": {"party_a_name":"晴川設計有限公司","party_a_id":"12345678","party_a_email":"a@example.com","party_b_name":"林虛構","party_b_id":"A100000001","party_b_email":"b@example.com","scope":"品牌識別設計\n含 logo 與配色","deliverable":"原始檔一份\nPDF 規範手冊一份","deadline":"2027/03/31","amount":"120000","milestones":"簽約 30%、驗收通過 70%","interest_rate":"5","acceptance_days":"7","fix_days":"10","warranty_months":"6","change_reply_days":"5","penalty_cap_pct":"20","fm_days":"30","cure_days":"14","ip_owner":"a","penalty_rate":"0.1","court":"臺灣臺北地方法院"},
  "nda": {"party_a_name":"晴川設計有限公司","party_a_id":"12345678","party_b_name":"林虛構","party_b_id":"A100000001","purpose":"評估合作開發","term_years":"3","penalty":"500000"},
  "loan": {"party_a_name":"林虛構","party_b_name":"陳測試","amount":"200000","rate":"5","term_months":"12","repay_day":"5"},
  "consign": {"party_a_name":"林虛構","party_b_name":"陳測試","task":"代辦公司登記","fee":"8000","term":"2027/01/01 - 2027/06/30"},
  "employ": {"party_a_name":"晴川設計有限公司","party_b_name":"陳測試","position":"視覺設計師","start_date":"2027/02/01","salary":"45000","work_hours":"8"},
  "lease": {"party_a_name":"林虛構","party_b_name":"陳測試","address":"測試市範例路 1 號","rent":"20000","deposit":"40000","term":"2027/01/01 - 2027/12/31"},
  "sale": {"party_a_name":"林虛構","party_b_name":"陳測試","item":"二手鋼琴一台","price":"80000","delivery":"賣方送達買方住所"},
  "dunning": {"party_a_name":"林虛構","party_a_address":"測試市範例路 1 號","party_b_name":"陳測試","party_b_address":"測試市範例路 2 號","contract_subject":"設計服務報酬","original_due_date":"2027/01/31","amount_owed":"50000","interest_rate":"5","grace_days":"7"},
  "cert-mail": {"party_a_name":"林虛構","party_a_address":"測試市範例路 1 號","party_b_name":"陳測試","party_b_address":"測試市範例路 2 號","subject":"請給付報酬","facts":"已完成交付","request":"給付新臺幣五萬元","deadline_days":"10"},
  "custom": {"party_a_name":"林虛構","party_b_name":"陳測試","title":"測試服務契約","body":"第一條 測試內容\n第二條 其他約定"},
};

const OLD_FULL: Record<string, string[]> = {
  "freelance": [
    "接案 / 承攬合約",
    "1|契約主旨|定作人 「晴川設計有限公司」（統一編號 / 身分證字號：12345678，下稱「甲方」）與承攬人 「林虛構」（統一編號 / 身分證字號：A100000001，下稱「乙方」）就下列事項，本於誠實信用原則，依民法第四百九十條承攬之規定訂立本契約。|民法 §490、民法 §153",
    "2|工作範圍與交付|乙方應為甲方完成下列工作：\n品牌識別設計\n含 logo 與配色\n\n乙方應交付下列成果：\n原始檔一份\nPDF 規範手冊一份\n\n交付物未載明規格者，應具通常效用及商業上可接受之品質。|民法 §490、民法 §492",
    "3|時程|乙方應於 2027/03/31 前完成全部工作並交付甲方驗收，該期限為確定期限，屆期未交付者，乙方自負給付遲延責任。如因甲方協力不足或不可歸責於乙方之事由致無法準時交付者，交付期限順延。|民法 §229、民法 §507",
    "4|報酬與里程碑付款|本契約之報酬總額為新臺幣 壹拾貳萬 元整（NT$ 120000）。\n雙方明示排除民法第五百零五條「完工後一次給付」之預設，報酬依下列里程碑分期給付：簽約 30%、驗收通過 70%。\n甲方應於各期條件成就後依乙方指定之方式為給付；逾期給付者，乙方得就遲延部分按年息 5% 計付遲延利息。|民法 §505、民法 §203、民法 §233",
    "5|定作人協力義務|甲方應於合理期間內提供乙方完成工作所需之素材、資訊、權限及回饋。甲方未盡協力義務者，乙方得定相當期限催告；逾期仍不協力者，乙方得依民法第五百零七條解除契約，並就已完成部分請求報酬及賠償因此所受之損害。|民法 §507",
    "6|變更管理|任一方就工作範圍、交付物或時程之變更，應以書面提出。他方應於 5 日內評估其對報酬及時程之影響並回覆，經雙方書面確認後始生效力。未經書面確認之變更，乙方不負履行義務。|民法 §506",
    "7|驗收|甲方應於乙方交付後 7 日內依約定標準完成驗收，逾期未為驗收或未具體指明缺失者，視為驗收通過。驗收發現缺失者，甲方應具體列明，乙方應於 10 日內無償修補後再行驗收。驗收通過之日為報酬給付及工作危險移轉之時點。|民法 §492、民法 §505、民法 §508",
    "8|瑕疵擔保與保固|乙方就其完成之工作負瑕疵擔保責任。自驗收通過之日起 6 個月內，乙方應就可歸責於己之瑕疵免費修補；甲方並得依民法第四百九十三條至第四百九十五條行使減少報酬、解除契約或損害賠償等救濟。但因甲方提供之素材、指示或第三人所致之瑕疵，不在此限。\n注意：定作人之瑕疵發見及權利行使有時效限制（民法第四百九十八條、第五百十四條），乙方故意不告知瑕疵者，其免責特約無效（民法第五百零一條之一）。|民法 §492、民法 §493、民法 §494、民法 §495、民法 §498、民法 §514",
    "9|智慧財產權|乙方完成之工作成果，其著作財產權及其他智慧財產權，自報酬全額給付完成之日起全部移轉歸甲方所有，乙方應協同辦理一切權利移轉手續。著作人格權不得讓與，乙方同意於甲方依約利用範圍內不行使著作人格權。\n乙方為完成工作所使用之既有著作、開源元件及通用工具元件，其權利仍歸乙方或原權利人所有，乙方就甲方利用工作成果所必要之範圍授權甲方使用。\n乙方保證其交付之成果未侵害任何第三人之智慧財產權或其他權利；如有第三人主張權利，乙方應負責排除並賠償甲方因此所受之損害。|著作權法 §12、著作權法 §21、著作權法 §37",
    "10|逾期違約金|乙方逾期交付者，每逾一日應按本契約報酬總額之 0.1% 計付違約金，但違約金總額以本契約報酬之 20% 為上限。本違約金為損害賠償總額之預定，如約定顯失公平，當事人得請求法院酌減。|民法 §229、民法 §250、民法 §252",
    "11|損害賠償與責任上限|除因故意、重大過失、侵害他方智慧財產權、違反保密義務或致人身傷害之情形外，任一方依本契約所負之累計損害賠償責任，以本契約報酬總額為上限，且不含間接損害及所失利益。他方與有過失者，得依民法第二百十七條減免賠償。|民法 §216、民法 §217",
    "12|保密義務|雙方對於因履行本契約而知悉之他方營業秘密、客戶資料及其他非公開資訊，於本契約終止後 三 年內仍負保密義務；其屬營業秘密者，於該營業秘密存續期間持續負保密義務。但已公開、自第三人合法取得或依法令應揭露者，不在此限。|營業秘密法 §2",
    "13|不可抗力|因天災、戰爭、疫病、政府命令等非可歸責於當事人且不可預見之事由致無法履約者，該當事人於該事由存續期間免負遲延或不履行責任，但應即時通知他方並採取合理措施減輕損害。前述事由持續逾 30 日者，任一方得終止本契約並就已履行部分結算。|民法 §225、民法 §230",
    "14|契約終止|甲方得依民法第五百十一條於工作完成前隨時終止契約，但應賠償乙方已完成部分之報酬、已投入之必要成本及合理利潤。任一方有重大違約者，他方得定 14 日期限催告改正，逾期未改正者得解除契約；契約目的因而不能達成者，得逕行解除。契約解除後，雙方互負回復原狀義務。|民法 §511、民法 §254、民法 §256、民法 §259",
    "15|稅費與發票|本契約報酬之含稅 / 未稅應於報價時明示；乙方應依法開立統一發票。涉扣繳者，依所得稅法第八十八條辦理。|",
    "16|電子簽署|雙方同意本契約以電子文件及電子簽章方式簽署，依電子簽章法第五條，其效力不因屬電子形式而受否認，與紙本簽署具同等法律效力；採電子方式簽署係經雙方合意。系統留存之簽署時間戳記、IP 位址及簽名雜湊值供查驗。如以經許可憑證之數位簽章簽署者，依同法第六條推定為本人親簽且內容未經竄改。|電子簽章法 §5、電子簽章法 §6",
    "17|通知|本契約之通知應以書面或電子郵件為之，於送達他方時生效；對非對話人之意思表示，於通知到達相對人時發生效力。|民法 §94、民法 §95",
    "18|管轄法院|因本契約所生爭議，雙方同意以 臺灣臺北地方法院 為第一審管轄法院。|",
    "19|一般條款|本契約部分條款無效者，不影響其餘條款之效力。本契約為雙方之完整合意，變更或補充應以書面為之。任一方非經他方書面同意，不得將本契約之權利義務讓與第三人。|民法 §111、民法 §294",
  ],
  "nda": [
    "保密協議 NDA",
    "1|締約目的|甲方「晴川設計有限公司」與乙方「林虛構」為下列目的進行合作或洽談：\n評估合作開發\n為保護雙方因此揭露之機密資訊，特訂立本協議。|民法 §153",
    "2|機密資訊定義|本協議所稱機密資訊，係指任何一方以口頭、書面、電子或其他形式所揭露，且符合營業秘密法第二條要件之資訊，包括但不限於：技術、製程、客戶名單、財務、產品計畫、原始碼及個人資料。|營業秘密法 §2、個資法 §27",
    "3|保密義務|受領方應以善良管理人之注意義務保管機密資訊，僅得用於前述目的，非經揭露方書面同意，不得向第三人揭露或為其他目的利用。|民法 §535",
    "4|保密期間|本協議自雙方簽署之日起生效，保密義務於協議終止後 3 年內繼續有效；其屬營業秘密法所定營業秘密者，於該營業秘密存續期間持續負保密義務，不受前述年限之限制。|營業秘密法 §2",
    "5|違約責任|任一方違反本協議者，應賠償他方因此所受之一切損害，並另應給付懲罰性違約金新臺幣 500000 元。|民法 §227、民法 §250",
    "6|管轄法院|因本協議所生爭議，雙方同意以 臺灣臺北地方法院 為第一審管轄法院。|",
    "7|電子簽署|雙方合意本協議以電子文件及電子簽章方式簽署，依電子簽章法第五條，其效力不因屬電子形式而受否認，與紙本簽署具同等法律效力；如以經許可憑證之數位簽章簽署者，依同法第六條推定為本人親簽且內容未經竄改。|電子簽章法 §5、電子簽章法 §6",
  ],
  "loan": [
    "消費借貸契約",
    "1|借款金額與交付|貸與人「林虛構」（下稱甲方）借予借用人「陳測試」（下稱乙方）新臺幣 貳拾萬 元整（NT$ 200000），乙方應於本契約簽署日收訖。|民法 §474",
    "2|利率|本借款年利率為百分之 5（依民法第二百零五條規定，約定利率不得逾年息百分之十六）。|民法 §205",
    "3|還款方式|借款期間共 12 個月，乙方應自次月起每月 5 日按月平均攤還本息予甲方指定帳戶。|",
    "4|提前清償|乙方得隨時提前清償全部或一部借款，無須支付違約金。|",
    "5|違約處理|乙方逾期未還達 30 日者，視為全部到期，甲方得就剩餘本息一次請求，並得依法聲請強制執行。|民法 §250",
    "6|管轄法院|因本契約所生爭議，以 臺灣臺北地方法院 為第一審管轄法院。|",
  ],
  "consign": [
    "委任契約",
    "1|委任事務|委任人「林虛構」委託受任人「陳測試」處理下列事務：\n代辦公司登記|民法 §528",
    "2|注意義務|受任人於受有報酬之情形下，應以善良管理人之注意處理委任事務。|民法 §535",
    "3|期間與報酬|委任期間為 2027/01/01 - 2027/06/30。委任人應於事務處理完畢後給付報酬新臺幣 捌仟 元整（NT$ 8000）。|",
    "4|終止|當事人之任一方得隨時終止本契約，但於不利於他方之時期終止者，應賠償他方因此所受之損害。|",
    "5|管轄法院|因本契約所生爭議，以 臺灣臺北地方法院 為第一審管轄法院。|",
  ],
  "employ": [
    "勞動契約",
    "1|契約性質|雇主「晴川設計有限公司」聘僱勞工「陳測試」擔任：\n視覺設計師\n本契約為不定期契約，依勞動基準法第九條之規定。|勞基法 §9",
    "2|到職日與工時|勞工應於 2027/02/01 到職。每日正常工時 8 小時，每週不得超過四十小時。|",
    "3|工資|月薪新臺幣 肆萬伍仟 元整（NT$ 45000），於每月 5 日以匯款方式給付。工資不得低於行政院公告之基本工資。|勞基法 §21、勞基法 §22",
    "4|休假|勞工依勞基法享有特別休假、請假及國定假日。|",
    "5|保密與競業|勞工於在職及離職後 一 年內，不得使用或洩漏雇主之營業秘密。|營業秘密法 §2",
    "6|管轄法院|因本契約所生爭議，以勞工提供勞務地之地方法院為管轄法院。|",
  ],
  "lease": [
    "租賃契約",
    "1|租賃標的|出租人「林虛構」將下列不動產出租予承租人「陳測試」：\n測試市範例路 1 號|民法 §421",
    "2|租賃期間|租賃期間為 2027/01/01 - 2027/12/31。|",
    "3|租金與押金|月租金新臺幣 20000 元，承租人應於每月 5 日前匯入出租人指定帳戶。押金新臺幣 40000 元（依土地法第九十九條，擔保金不得超過二個月租金總額，超過部分承租人得抵付租金），於本契約終止且租賃物返還無瑕疵時，無息返還。|民法 §439、土地法 §99",
    "4|使用方式|承租人應依租賃物之性質為通常之使用，不得違法使用或轉租。|",
    "5|修繕|租賃物之修繕，除契約另有約定外，由出租人負擔。|",
    "6|管轄法院|因本契約所生爭議，以租賃物所在地之地方法院為管轄法院。|",
  ],
  "sale": [
    "買賣契約",
    "1|買賣標的|出賣人「林虛構」將下列標的物出賣予買受人「陳測試」：\n二手鋼琴一台|民法 §345",
    "2|價金|總價金為新臺幣 捌萬 元整（NT$ 80000）。|",
    "3|交付|交付方式：\n賣方送達買方住所|",
    "4|瑕疵擔保|出賣人應擔保標的物於危險移轉時無滅失或減少其價值之瑕疵。買受人受領標的物後應從速檢查，發現有應由出賣人負擔保責任之瑕疵時，應即通知出賣人，怠於通知者，除依通常檢查不能發見之瑕疵外，視為承認所受領之物（民法第三百五十六條）。買受人因物有瑕疵而得解除契約或請求減少價金之權利，於物之交付後六個月間，或契約解除後六個月間不行使而消滅（民法第三百六十五條）。|民法 §354、民法 §356、民法 §365",
    "5|管轄法院|因本契約所生爭議，以 臺灣臺北地方法院 為第一審管轄法院。|",
  ],
  "dunning": [
    "催款通知書",
    "1|事實摘要|茲就 台端「陳測試」與本人「林虛構」間，因 設計服務報酬 所生之債務，依約應於 2027/01/31 給付新臺幣 伍萬 元整（NT$ 50000），惟迄今尚未獲清償。|民法 §229",
    "2|催告意旨|依民法第二二九條規定，給付有確定期限者，債務人自期限屆滿時起，負遲延責任。台端既已逾原約定給付期，自應負給付遲延之責。|民法 §229",
    "3|法定遲延利息|依民法第二三三條，遲延之債務，以支付金錢為標的者，債權人得請求依法定利率計算之遲延利息。本債務自 2027/01/31 翌日起，按年息百分之 5 計算遲延利息。|民法 §233",
    "4|寬限期與後續處理|為維雙方情誼，本人特給予 7 日寬限期，請台端自收受本通知翌日起 7 日內，將前述本金及利息匯入本人指定帳戶。逾期未獲清償者，本人將依法另以存證信函正式催告並保留一切法律追訴權利，包括但不限於聲請支付命令、強制執行及訴訟程序。|民法 §250",
    "5|本通知性質|本通知為民事債務之催告通知，不具強制執行效力。如台端對本債務有異議，請於前述寬限期內以書面提出，逾期未提出視為無異議。|",
  ],
  "cert-mail": [
    "存證信函草稿",
    "1|主旨|請給付報酬|",
    "2|說明 ── 事實|一、緣下列事實：\n已完成交付|民法 §94",
    "3|說明 ── 請求|二、為此特函請台端：\n給付新臺幣五萬元\n請於收受本存證信函翌日起 10 日內辦理為荷。|民法 §95",
    "4|說明 ── 法律保留|三、本函依郵政存證信函辦法製作，作為意思表示送達之證據。倘逾期未獲處理，本人將依法循民事或刑事程序主張權利，特此通知，俾免訟累。|郵政法 §10",
    "5|使用方式（非信函內容，僅為說明）|※ 本 PDF 為草稿，請依下列步驟辦理：\n1. 至全台各郵局櫃台索取「郵政存證信函」三聯式專用紙，將本草稿內容謄寫或列印於專用紙。\n2. 一式三份（寄件人、收件人、郵局存查各一份）。\n3. 以雙掛號方式寄出，保留收據與回執。\n4. 收件人收受後即生「意思表示到達」效力（民法 §95）。|",
  ],
  "custom": [
    "測試服務契約",
    "1|當事人|甲方「林虛構」與乙方「陳測試」訂立本契約，雙方同意遵守下列各條規定。|民法 §153",
    "2|契約內容|第一條 測試內容\n第二條 其他約定|",
  ],
};

const OLD_BLANK: Record<string, Record<number, string>> = {
  "freelance": {
    1: "1|契約主旨|定作人 「晴川設計有限公司」（統一編號 / 身分證字號：__________，下稱「甲方」）與承攬人 「林虛構」（統一編號 / 身分證字號：__________，下稱「乙方」）就下列事項，本於誠實信用原則，依民法第四百九十條承攬之規定訂立本契約。|民法 §490、民法 §153",
    2: "2|工作範圍與交付|乙方應為甲方完成下列工作：\n品牌識別設計\n含 logo 與配色\n\n乙方應交付下列成果：\n__________\n\n交付物未載明規格者，應具通常效用及商業上可接受之品質。|民法 §490、民法 §492",
    4: "4|報酬與里程碑付款|本契約之報酬總額為新臺幣 壹拾貳萬 元整（NT$ 120000）。\n雙方明示排除民法第五百零五條「完工後一次給付」之預設，報酬依下列里程碑分期給付：__________。\n甲方應於各期條件成就後依乙方指定之方式為給付；逾期給付者，乙方得就遲延部分按年息 __________% 計付遲延利息。|民法 §505、民法 §203、民法 §233",
    6: "6|變更管理|任一方就工作範圍、交付物或時程之變更，應以書面提出。他方應於 __________ 日內評估其對報酬及時程之影響並回覆，經雙方書面確認後始生效力。未經書面確認之變更，乙方不負履行義務。|民法 §506",
    7: "7|驗收|甲方應於乙方交付後 __________ 日內依約定標準完成驗收，逾期未為驗收或未具體指明缺失者，視為驗收通過。驗收發現缺失者，甲方應具體列明，乙方應於 __________ 日內無償修補後再行驗收。驗收通過之日為報酬給付及工作危險移轉之時點。|民法 §492、民法 §505、民法 §508",
    8: "8|瑕疵擔保與保固|乙方就其完成之工作負瑕疵擔保責任。自驗收通過之日起 __________ 個月內，乙方應就可歸責於己之瑕疵免費修補；甲方並得依民法第四百九十三條至第四百九十五條行使減少報酬、解除契約或損害賠償等救濟。但因甲方提供之素材、指示或第三人所致之瑕疵，不在此限。\n注意：定作人之瑕疵發見及權利行使有時效限制（民法第四百九十八條、第五百十四條），乙方故意不告知瑕疵者，其免責特約無效（民法第五百零一條之一）。|民法 §492、民法 §493、民法 §494、民法 §495、民法 §498、民法 §514",
    9: "9|智慧財產權|乙方完成之工作成果，其著作財產權及相關智慧財產權由甲乙雙方共有，任一方利用前應徵得他方書面同意。|著作權法 §12、著作權法 §21、著作權法 §37",
    10: "10|逾期違約金|乙方逾期交付者，每逾一日應按本契約報酬總額之 __________% 計付違約金，但違約金總額以本契約報酬之 __________% 為上限。本違約金為損害賠償總額之預定，如約定顯失公平，當事人得請求法院酌減。|民法 §229、民法 §250、民法 §252",
    13: "13|不可抗力|因天災、戰爭、疫病、政府命令等非可歸責於當事人且不可預見之事由致無法履約者，該當事人於該事由存續期間免負遲延或不履行責任，但應即時通知他方並採取合理措施減輕損害。前述事由持續逾 __________ 日者，任一方得終止本契約並就已履行部分結算。|民法 §225、民法 §230",
    14: "14|契約終止|甲方得依民法第五百十一條於工作完成前隨時終止契約，但應賠償乙方已完成部分之報酬、已投入之必要成本及合理利潤。任一方有重大違約者，他方得定 __________ 日期限催告改正，逾期未改正者得解除契約；契約目的因而不能達成者，得逕行解除。契約解除後，雙方互負回復原狀義務。|民法 §511、民法 §254、民法 §256、民法 §259",
    18: "18|管轄法院|因本契約所生爭議，雙方同意以 __________ 為第一審管轄法院。|",
  },
  "nda": {
    5: "5|違約責任|任一方違反本協議者，應賠償他方因此所受之一切損害，並另應給付懲罰性違約金新臺幣 __________ 元。|民法 §227、民法 §250",
  },
  "loan": {
    3: "3|還款方式|借款期間共 12 個月，乙方應自次月起每月 __________ 日按月平均攤還本息予甲方指定帳戶。|",
  },
  "consign": {
    3: "3|期間與報酬|委任期間為 __________。委任人應於事務處理完畢後給付報酬新臺幣 _______ 元整（NT$ __________）。|",
  },
  "employ": {
    2: "2|到職日與工時|勞工應於 2027/02/01 到職。每日正常工時 __________ 小時，每週不得超過四十小時。|",
  },
  "lease": {
    2: "2|租賃期間|租賃期間為 __________。|",
    3: "3|租金與押金|月租金新臺幣 20000 元，承租人應於每月 5 日前匯入出租人指定帳戶。押金新臺幣 __________ 元（依土地法第九十九條，擔保金不得超過二個月租金總額，超過部分承租人得抵付租金），於本契約終止且租賃物返還無瑕疵時，無息返還。|民法 §439、土地法 §99",
  },
  "sale": {
    3: "3|交付|交付方式：\n__________|",
  },
  "dunning": {
    3: "3|法定遲延利息|依民法第二三三條，遲延之債務，以支付金錢為標的者，債權人得請求依法定利率計算之遲延利息。本債務自 2027/01/31 翌日起，按年息百分之 __________ 計算遲延利息。|民法 §233",
  },
  "cert-mail": {},
  "custom": {
    0: "自訂模板",
  },
};

const OLD_BLANK_MARKED: Record<string, Record<number, string>> = {
  "freelance": {
    1: "1|契約主旨|定作人 「晴川設計有限公司」（下稱「甲方」）與承攬人 「林虛構」（下稱「乙方」）就下列事項，本於誠實信用原則，依民法第四百九十條承攬之規定訂立本契約。|民法 §490、民法 §153",
    2: "2|工作範圍與交付|乙方應為甲方完成下列工作：\n品牌識別設計\n含 logo 與配色\n\n交付物未載明規格者，應具通常效用及商業上可接受之品質。|民法 §490、民法 §492",
    4: "4|報酬與里程碑付款|本契約之報酬總額為新臺幣 壹拾貳萬 元整（NT$ 120000）。\n雙方明示排除民法第五百零五條「完工後一次給付」之預設，報酬依下列里程碑分期給付：__________。\n甲方應於各期條件成就後依乙方指定之方式為給付；逾期給付者，乙方得就遲延部分按年息 __________% 計付遲延利息。|民法 §505、民法 §203、民法 §233",
    6: "6|變更管理|任一方就工作範圍、交付物或時程之變更，應以書面提出。他方應於 __________ 日內評估其對報酬及時程之影響並回覆，經雙方書面確認後始生效力。未經書面確認之變更，乙方不負履行義務。|民法 §506",
    7: "7|驗收|甲方應於乙方交付後 __________ 日內依約定標準完成驗收，逾期未為驗收或未具體指明缺失者，視為驗收通過。驗收發現缺失者，甲方應具體列明，乙方應於 __________ 日內無償修補後再行驗收。驗收通過之日為報酬給付及工作危險移轉之時點。|民法 §492、民法 §505、民法 §508",
    8: "8|瑕疵擔保與保固|乙方就其完成之工作負瑕疵擔保責任。自驗收通過之日起 __________ 個月內，乙方應就可歸責於己之瑕疵免費修補；甲方並得依民法第四百九十三條至第四百九十五條行使減少報酬、解除契約或損害賠償等救濟。但因甲方提供之素材、指示或第三人所致之瑕疵，不在此限。\n注意：定作人之瑕疵發見及權利行使有時效限制（民法第四百九十八條、第五百十四條），乙方故意不告知瑕疵者，其免責特約無效（民法第五百零一條之一）。|民法 §492、民法 §493、民法 §494、民法 §495、民法 §498、民法 §514",
    9: "9|智慧財產權|乙方完成之工作成果，其著作財產權及相關智慧財產權由甲乙雙方共有，任一方利用前應徵得他方書面同意。|著作權法 §12、著作權法 §21、著作權法 §37",
    10: "10|逾期違約金|乙方逾期交付者，每逾一日應按本契約報酬總額之 __________% 計付違約金，但違約金總額以本契約報酬之 __________% 為上限。本違約金為損害賠償總額之預定，如約定顯失公平，當事人得請求法院酌減。|民法 §229、民法 §250、民法 §252",
    13: "13|不可抗力|因天災、戰爭、疫病、政府命令等非可歸責於當事人且不可預見之事由致無法履約者，該當事人於該事由存續期間免負遲延或不履行責任，但應即時通知他方並採取合理措施減輕損害。前述事由持續逾 __________ 日者，任一方得終止本契約並就已履行部分結算。|民法 §225、民法 §230",
    14: "14|契約終止|甲方得依民法第五百十一條於工作完成前隨時終止契約，但應賠償乙方已完成部分之報酬、已投入之必要成本及合理利潤。任一方有重大違約者，他方得定 __________ 日期限催告改正，逾期未改正者得解除契約；契約目的因而不能達成者，得逕行解除。契約解除後，雙方互負回復原狀義務。|民法 §511、民法 §254、民法 §256、民法 §259",
    18: "18|管轄法院|因本契約所生爭議，雙方同意以 __________ 為第一審管轄法院。|",
  },
  "nda": {
    5: "5|違約責任|任一方違反本協議者，應賠償他方因此所受之一切損害。|民法 §227、民法 §250",
  },
  "loan": {
    3: "3|還款方式|借款期間共 12 個月，乙方應自次月起每月 __________ 日按月平均攤還本息予甲方指定帳戶。|",
  },
  "consign": {
    3: "3|期間與報酬|委任期間由雙方另行約定。報酬由雙方另行約定。|",
  },
  "employ": {
    2: "2|到職日與工時|勞工應於 2027/02/01 到職。每日正常工時 __________ 小時，每週不得超過四十小時。|",
  },
  "lease": {
    2: "2|租賃期間|租賃期間由雙方另行約定。|",
    3: "3|租金與押金|月租金新臺幣 20000 元，承租人應於每月 5 日前匯入出租人指定帳戶。|民法 §439、土地法 §99",
  },
  "sale": {
    3: "3|交付|交付方式、時間及地點由雙方另行約定。|",
  },
  "dunning": {
    3: "3|法定遲延利息|依民法第二三三條，遲延之債務，以支付金錢為標的者，債權人得請求依法定利率計算之遲延利息。本債務自 2027/01/31 翌日起，按年息百分之 __________ 計算遲延利息。|民法 §233",
  },
  "cert-mail": {},
  "custom": {
    0: "自訂模板",
  },
};

const linesOf = (id: string, values: Values) => {
  const doc = buildContractDocument(id, values);
  return [doc.title, ...doc.clauses.map((c) => `${c.n}|${c.title}|${c.body}|${c.ref.join("、")}`)];
};
const clause = (id: string, n: number, values: Values) => buildContractDocument(id, values).clauses.find((c) => c.n === n)!;
const textOf = (id: string, values: Values) => linesOf(id, values).join("\n");
const requiredOf = (id: string): Values =>
  Object.fromEntries(getTemplate(id)!.fields.filter((f) => f.required).map((f) => [f.id, OLD_VALUES[id][f.id]]));
/** 建立頁新建的合約：範本預設值加上必填欄位。 */
const newValues = (id: string, extra: Values = {}): Values => ({ ...getTemplate(id)!.defaults, ...requiredOf(id), ...extra });
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const MONTHLY_3 = "借款期間共 12 個月，乙方應自次月起每月 5 日按月平均攤還本息予甲方指定帳戶。";
const MONTHLY_5 = "乙方逾期未還達 30 日者，視為全部到期，甲方得就剩餘本息一次請求，並得依法聲請強制執行。";
const NEW_SALE = "買受人因物有瑕疵而得解除契約或請求減少價金之權利，於買受人依前述規定為通知後六個月間不行使，或自物之交付時起經過五年而消滅；但出賣人故意不告知瑕疵者，不適用前述六個月之期間（民法第三百六十五條）。";
const COURT_CLAUSE: Record<string, number> = { loan: 6, nda: 6, consign: 5, sale: 5 };

describe("舊合約逐字不變", () => {
  const cases = TEMPLATES.map((t) => t.id);

  it.each(cases)("%s：沒有新欄位、沒有新記號（含只帶 omit_blank）", (id) => {
    const patched = (changed: Record<number, string>) => OLD_FULL[id].map((line, i) => changed[i] ?? line);
    expect(linesOf(id, OLD_VALUES[id])).toEqual(OLD_FULL[id]);
    expect(linesOf(id, { ...OLD_VALUES[id], omit_blank: "1" })).toEqual(OLD_FULL[id]);
    expect(linesOf(id, requiredOf(id))).toEqual(patched(OLD_BLANK[id]));
    expect(linesOf(id, { ...requiredOf(id), omit_blank: "1" })).toEqual(patched(OLD_BLANK_MARKED[id]));
  });
});

describe("借貸還款方式", () => {
  it("借貸選到期一次還清，全文沒有『攤還』也沒有連續底線", () => {
    for (const repay_day of ["", "5"]) {
      const text = textOf("loan", newValues("loan", { repay_method: "once", repay_day }));
      expect(text).not.toContain("攤還");
      expect(text).not.toMatch(/_{2,}/);
      expect(text).not.toMatch(/每月|視為全部到期|5 日/);
    }
  });

  it("一次還清：第 3、5 條換句，其他條與條號標題不變", () => {
    const monthly = linesOf("loan", newValues("loan"));
    const once = linesOf("loan", newValues("loan", { repay_method: "once" }));
    expect(once.map((l, i) => (l === monthly[i] ? 0 : i)).filter(Boolean)).toEqual([3, 5]);
    expect(once[3]).toBe("3|還款方式|借款期間共 12 個月，乙方應於借款期間屆滿時，一次清償全部本金及利息，並匯入甲方指定帳戶。|");
    expect(once[5]).toBe("5|違約處理|乙方於借款期間屆滿時未清償者，自屆滿翌日起負遲延責任，甲方得請求剩餘本息及遲延利息，並得依法聲請強制執行。|民法 §229、民法 §233");
  });

  it.each([["monthly"], [""], [" "], [undefined]])("還款方式 %j：第 3、5 條是原句", (method) => {
    const values: Values = { ...OLD_VALUES.loan, ...(method === undefined ? {} : { repay_method: method }) };
    expect(clause("loan", 3, values).body).toBe(MONTHLY_3);
    expect(clause("loan", 5, values).body).toBe(MONTHLY_5);
  });

  it("欄位：預設每月攤還，還款日註明分期才需要填，英文名稱與選項都有", () => {
    const loan = getTemplate("loan")!;
    expect(loan.defaults.repay_method).toBe("monthly");
    expect(loan.fields.find((f) => f.id === "repay_method")).toMatchObject({
      label: "還款方式", type: "select",
      options: [{ value: "monthly", label: "每月平均攤還" }, { value: "once", label: "到期一次還清" }],
    });
    expect(loan.fields.find((f) => f.id === "repay_day")!.label).toContain("分期才需要填");
    expect(getEnglishTemplateField("loan", "repay_method", "label", "")).toBe("Repayment method");
    expect(getEnglishTemplateOption("loan", "repay_method", "monthly", "")).toMatch(/monthly/i);
    expect(getEnglishTemplateOption("loan", "repay_method", "once", "")).toMatch(/single repayment/i);
    expect(getEnglishTemplateField("loan", "repay_day", "label", "")).toContain("installments only");
  });
});

describe("管轄法院", () => {
  it.each(Object.entries(COURT_CLAUSE))("%s：填高雄只有第 %i 條改變；空白是臺北", (id, n) => {
    const base = linesOf(id, newValues(id));
    const kaohsiung = linesOf(id, newValues(id, { court: "臺灣高雄地方法院" }));
    expect(kaohsiung.map((l, i) => (l === base[i] ? 0 : i)).filter(Boolean)).toEqual([n]);
    expect(kaohsiung[n]).toBe(base[n].replace("臺灣臺北地方法院", "臺灣高雄地方法院"));
    expect(base[n]).toBe(OLD_FULL[id][n]);
    for (const court of ["", "　 "]) expect(linesOf(id, newValues(id, { court }))).toEqual(base);

    const t = getTemplate(id)!;
    expect(t.defaults.court).toBe("臺灣臺北地方法院");
    expect(t.fields.find((f) => f.id === "court")).toMatchObject({ label: "管轄法院" });
    expect(t.fields.find((f) => f.id === "court")!.required).toBeFalsy();
    expect(getEnglishTemplateField(id, "court", "label", "")).toBe("Court of jurisdiction");
  });
});

describe("買賣瑕疵期限", () => {
  it("新建的買賣契約：第 4 條照現行第 365 條，條號、標題、法條不變", () => {
    const values = newValues("sale");
    const { body } = clause("sale", 4, values);
    expect(body).toContain(NEW_SALE);
    expect(body).toContain("通知後六個月");
    expect(body).toContain("經過五年");
    expect(body).not.toContain("交付後六個月");
    const shape = (lines: string[]) => lines.map((l) => [l.split("|")[0], l.split("|")[1], l.split("|").at(-1)]);
    expect(shape(linesOf("sale", values))).toEqual(shape(OLD_FULL.sale));
    expect(buildContractDocument("sale", values).legalBasis).toEqual(["民法 §345", "民法 §354"]);
  });

  it("記號不出現在合約文件、風險檢查、PDF 文字與表單欄位", async () => {
    const values = newValues("sale");
    expect(values.sale_365).toBe("1");
    const doc = buildContractDocument("sale", values);
    const fullText = doc.clauses.map((c) => c.body).join("\n");
    expect(JSON.stringify(doc)).not.toContain("sale_365");
    expect(JSON.stringify(runRiskCheck({ templateId: "sale", values, fullText }))).not.toContain("sale_365");
    for (const t of TEMPLATES) expect(t.fields.map((f) => f.id)).not.toContain("sale_365");

    const spy = vi.spyOn(wrap, "wrapLines");
    try {
      await renderContractPdf({ contractId: "sale-test", templateId: "sale", values, senderSignatureUrl: null, recipientSignatureUrl: null });
      const printed = spy.mock.calls.map(([text]) => text);
      expect(printed).toContain(doc.clauses[3].body);
      expect(printed.join("\n")).not.toContain("sale_365");
    } finally {
      spy.mockRestore();
    }
  });
});

describe("公開 API", () => {
  beforeEach(() => {
    fake.created.length = 0;
    fake.milestones.length = 0;
    vi.stubEnv("DATABASE_URL", "postgresql://fake.invalid/fake");
  });
  afterEach(() => vi.unstubAllEnvs());

  const create = async (templateId: string, values: Values) => {
    const response = await createPublic(new Request("http://localhost/api/v1/contracts", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer fake" },
      body: JSON.stringify({ templateId, values, partyASignature: "sig" }),
    }));
    expect(response.status).toBe(201);
    expect(fake.created).toHaveLength(1);
    return { json: await response.json(), stored: fake.created[0] };
  };

  it("買賣契約：伺服器補記號，存下來的條文是新句，回應格式不變", async () => {
    const { json, stored } = await create("sale", OLD_VALUES.sale);
    expect(stored.content).toContain(NEW_SALE);
    expect(stored.content).not.toContain("交付後六個月");
    expect(stored.content).not.toContain("sale_365");
    expect(stored.values).toStrictEqual({ ...OLD_VALUES.sale, sale_365: "1" });
    // PDF 與簽署頁用存下來的欄位值重新產生，也要是新句。
    expect(clause("sale", 4, stored.values).body).toContain(NEW_SALE);
    expect(JSON.stringify(json)).not.toContain("sale_365");
    expect(json).toStrictEqual({
      id: "demo", signingStatus: "AWAITING_RECIPIENT", recipientSignUrl: expect.stringContaining("/contracts/demo/sign?token=fake"),
      milestonesCreated: 1, document: { title: "買賣契約", clauses: 5, legalBasis: ["民法 §345", "民法 §354"] },
    });
  });

  it("借貸契約沒帶還款方式：每月攤還舊句，欄位值原樣存", async () => {
    const { stored } = await create("loan", OLD_VALUES.loan);
    expect(stored.content).toContain(MONTHLY_3);
    expect(stored.content).toContain(MONTHLY_5);
    expect(stored.values).toStrictEqual(OLD_VALUES.loan);
  });

  it("借貸契約選一次還清：存下的提醒只有一筆到期還款", async () => {
    await create("loan", { ...OLD_VALUES.loan, repay_method: "once", sign_date: "2027/01/10" });
    expect(fake.milestones.map((m) => [m.title, m.amount, ymd(m.dueDate)])).toEqual([["到期還款", 200000, "2028-01-10"]]);
  });
});

describe("付款提醒", () => {
  const rows = (extra: Values) =>
    parseMilestonesFromValues(newValues("loan", extra)).map((m) => [m.kind, m.title, m.amount, ymd(m.dueDate), m.note]);
  const ONCE_NOTE = "到期一次還清，金額只列本金，利息依年利率另計";

  it.each([
    ["中華民國 116 年 1 月 31 日", "1", "2027-02-28"],
    ["2028/01/31", "1", "2028-02-29"],
    ["2027/01/10", "12", "2028-01-10"],
    ["2027/08/31", "６", "2028-02-29"],
    ["2027/12/31", "2", "2028-02-29"],
  ])("一次還清：%s 簽約、%s 個月，到期日 %s", (sign_date, term_months, due) => {
    for (const repay_day of ["5", ""]) {
      expect(rows({ repay_method: "once", sign_date, term_months, repay_day }))
        .toEqual([["PAYMENT", "到期還款", 200000, due, ONCE_NOTE]]);
    }
  });

  it.each(["", " ", "0", "-3", "1.5", "一年", "999999999"])("一次還清但月數是 %j：照沒有寫付款日處理", (term_months) => {
    expect(rows({ repay_method: "once", sign_date: "2027/01/10", term_months }))
      .toEqual([["PAYMENT", "報酬款", undefined, "2027-02-09", "合約沒有寫付款日，先排在簽約後 30 天，請自行調整"]]);
  });

  it.each(["monthly", "", undefined])("每月攤還（%j）跟改動前相同", (method) => {
    const extra = { sign_date: "2027/01/31", repay_day: "31", ...(method === undefined ? {} : { repay_method: method }) };
    const values: Values = { ...OLD_VALUES.loan, ...extra };
    expect(parseMilestonesFromValues(values)).toEqual([
      { kind: "PAYMENT", title: "第 1 期還款", dueDate: new Date(2027, 1, 28), note: "每月 31 日還款，共 12 期，金額請自行填寫" },
    ]);
  });
});

describe("說明頁", () => {
  const page = async (id: string) => renderToStaticMarkup(await TemplateLandingPage({ params: Promise.resolve({ id }) }));
  const en = (id: string) => JSON.stringify(TEMPLATE_COPY_EN[id]);

  it.each(TEMPLATES.map((t) => t.id))("%s：中英文都沒有寫錯的說法", async (id) => {
    const WRONG = /§\s?819|第 819 條|視為定期型|無請求權|不能追溯/;
    expect(await page(id)).not.toMatch(WRONG);
    expect(en(id)).not.toMatch(WRONG);
    expect(en(id)).not.toMatch(/unenforceable on the excess|demand may be made anytime|back-dated|notify within 6 months/);
  });

  it("買賣：六個月從通知起算、交付起五年、故意不告知不適用", async () => {
    const zh = await page("sale");
    expect(zh).toContain("六個月從通知起算");
    expect(zh).toContain("自交付時起經過五年");
    expect(zh).toMatch(/故意不告知瑕疵的，不適用六個月/);
    expect(en("sale")).toMatch(/six months run from that notice/);
    expect(en("sale")).toMatch(/five years have passed since delivery/);
    expect(en("sale")).toMatch(/intentionally concealed/);
  });

  it("借貸、承攬、催款照現行條文", async () => {
    const loan = await page("loan");
    expect(loan).toContain("超過部分之約定無效");
    expect(loan).toContain("貸與人要定一個月以上的期限催告");
    expect(en("loan")).toMatch(/excess is void/);
    expect(en("loan")).toMatch(/at least one month/);

    expect(await page("freelance")).toContain("要先取得全體共有人同意才能利用（著作權法 §40-1）");
    expect(en("freelance")).toMatch(/consent of all co-owners \(Copyright Act §40-1\)/);

    expect(await page("dunning")).toContain("有約定到期日的，遲延利息從到期隔天起算，通知書寫清楚只是方便對方核對");
    expect(en("dunning")).toMatch(/interest runs from the day after it/);
  });
});
