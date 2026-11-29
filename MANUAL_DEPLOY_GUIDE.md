# HaatStack Manual Deploy Guide (Mac Terminal, step-by-step)

Total time: ~5 minute. Tumhara KrishiMitra kuch effect nahi hoga — alag worker + alag D1 banta hai.

---

## STEP 0 — Files ready karo

1. Is chat ke workspace se **`haatstack-project.zip` download** karo
2. Double-click karke extract karo (Mac pe Archive Utility khud kar deta hai)
3. **Terminal** kholo (Spotlight → "Terminal") aur folder me jao:

```bash
cd ~/Downloads/haatstack
```
(Folder jahan extract hua hai wahi path dena — `ls` chala ke check kar lo ki `package.json` dikhe)

```bash
npm install
```
(1-2 min lagega, node_modules download hoga)

---

## STEP 1 — Cloudflare login

```bash
npx wrangler login
```
Browser khulega → **Allow** dabao → terminal me "Successfully logged in" aayega.

---

## STEP 2 — D1 database banao

```bash
npx wrangler d1 create haatstack-db
```

Terminal me aisa output aayega:

```
✅ Successfully created DB 'haatstack-db'
database_id = "A1B2C3D4-XXXX-XXXX-XXXX-XXXXXXXXXXXX"
```

**Ye `database_id` copy kar lo!**

---

## STEP 3 — database_id config me daalo (IMPORTANT!)

VS Code (ya kisi bhi editor) me **`wrangler.toml`** file kholo.

Neeche wali line dhundo:

```toml
database_id = "REPLACE_ME_AFTER_d1_create"
```

`REPLACE_ME_AFTER_d1_create` hata kar STEP 2 wala id paste karo:

```toml
database_id = "A1B2C3D4-XXXX-XXXX-XXXX-XXXXXXXXXXXX"
```
(aisa hi tumne KrishiMitra me kiya hoga) — **Save** karo.

---

## STEP 4 — Database me tables banao (schema push)

```bash
npx wrangler d1 execute haatstack-db --remote --file=./migrations/0001_init.sql
```

Confirmation puchhe to `y` Enter. Output me "Executed 12 queries" jaisa kuch aayega.

---

## STEP 5 — Security secret set karo

```bash
npx wrangler secret put JWT_SECRET
```

Ye tumse ek value maangega (typing dikhegi nahi — hidden hota hai, dar mat lagna).

Koi strong random text daalo — jaise apne laptop pe terminal me ye chala kar jo mile wo paste karo:

```bash
openssl rand -hex 32
```

---

## STEP 6 — DEPLOY! 🚀

```bash
npm run deploy
```

Ye build karega aur deploy karega. End me aisa dikhega:

```
Deployed haatstack triggers
  https://haatstack.nabanbora973.workers.dev
```

---

## STEP 7 — LIVE CHECK ✅

Browser me kholo:

1. `https://haatstack.nabanbora973.workers.dev/api/health` → `{"status":"ok",...}` dikhe
2. `https://haatstack.nabanbora973.workers.dev/` → HaatStack homepage
3. `https://haatstack.nabanbora973.workers.dev/s/brahmaputra-leaf` → Reference tea store (pehli request pe auto-seed hota hai)
4. `https://haatstack.nabanbora973.workers.dev/auth` → Seller login → `tea@haatstack.in` / `haatstack2026`

**App LIVE hai — koi bhi duniya ka seller yahan apni store bana sakta hai.** 🎉

---

## Agar error aaye (common fixes)

| Error | Fix |
|---|---|
| `database_id "REPLACE_ME..." invalid` | STEP 3 bhool gaye — wrangler.toml me id daalo |
| `Not logged in` | Dobara `npx wrangler login` chalao |
| `stack exhausted` ya deploy me hang | Terminal band karke dobara try karo |
| Health check fail ho jaye | 30 sec wait karke refresh — pehli request pe DB seed hota hai |
| Kuch aur | Chat me error paste kar do, main debug kar dunga |

## Future updates deploy karne ke liye

Code badlo → sirf ye chalao:
```bash
npm run deploy
```

## Baad me custom domain (optional)

Jaise KrishiMitra me kiya — Cloudflare Dashboard → Workers & Pages → **haatstack** → Custom Domains → apna domain add karo.
