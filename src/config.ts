import { z } from "zod";

const defaultWatchUrl =
  "https://www.langtons.com.au/auctions?cgid=cat-l1-auctions&prefn1=brand&prefv1=ARRAS%7CBANNOCKBURN+VINEYARDS%7CBASS+PHILLIP+WINES%7CBENJAMIN+LEROUX%7CBINDI%7CBRUNO+GIACOSA%7CCHATEAU+HAUT-BRION%7CCHATEAU+LABEGORCE%7CCHATEAU+LEOVILLE-LAS-CASES%7CCHATEAU+MARGAUX%7CCHATEAU+MONT-REDON%7CCLONAKILLA%7CCLOS+CIBONNE%7CCRAIGLEE%7CCURLY+FLAT%7CDEEP+WOODS+ESTATE%7CDOMAINE+DUJAC%7CDOMAINE+FAIVELEY%7CFELTON+ROAD%7CFRANKLAND+ESTATE%7CFRITZ+HAAG%7CG.D.+VAJRA%7CGAJA%7CGIACONDA%7CGROSSET%7CJASPER+HILL%7CJOH.+JOS.+PRUM%7CKIENTZLER%7CKUMEU+RIVER+WINES%7CLAKE%27S+FOLLY%7CLOWESTOFT%7CMOSS+WOOD%7CMOUNT+MARY%7COCCHIPINTI%7COCHOTA+BARRELS%7COKONOMIERAT+REBHOLZ%7CPATRICK+SULLIVAN%7CPIERRE+YVES+COLIN+MOREY%7CPIERRE-YVES+COLIN-MOREY%7CPOOLEY%7CRAVENSWORTH%7CSAVATERRE%7CSORRENBERG%7CTOLPUDDLE+VINEYARD%7CTRIMBACH%7CWENDOUREE%7CWINE+BY+FARR%7CYERINGBERG&sz=24&start=24&srule=closing-soon";

const envSchema = z.object({
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.string().default("info"),
  WATCH_URL: z.preprocess((value) => (value === "" ? undefined : value), z.string().url().default(defaultWatchUrl)),
  POLL_INTERVAL_SECONDS: z.coerce.number().int().positive().default(900),
  RUN_INITIAL_POLL: z.coerce.boolean().default(true),
  SCRAPE_TIMEOUT_SECONDS: z.coerce.number().int().positive().default(45),
  RESULT_PAGE_SIZE: z.coerce.number().int().positive().default(60),
  MAX_RESULT_PAGES: z.coerce.number().int().positive().default(30),
  FETCH_DETAIL_PAGES: z.coerce.boolean().default(true),
  DETAIL_PAGE_CONCURRENCY: z.coerce.number().int().positive().default(3),
  DETAIL_PAGE_LIMIT: z.coerce.number().int().min(0).default(48),
  HEADLESS: z.coerce.boolean().default(true)
});

export const config = envSchema.parse(process.env);
