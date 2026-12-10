# قاعدة الحساب · Account rule

اقرأ ده قبل أي كود بيتعامل مع الحساب أو الفلوس أو استرجاع اللاعب.

- **الصف الحقيقي** هو الوحيد اللي `earn_players.merged_into is null`. أي صف فيه `merged_into` هو **قبر** (tombstone) اتدمج في صف تاني وخلاص.
- **أي استعلام بيجمع** فلوس أو جواهر أو انتصارات لازم يفلتر `merged_into is null`. من غير الفلتر الحساب بيتحسب مرتين.
- **القبر مايحملش محفظة**: `coins`, `gems`, `race_wins` بتتسفر صفر لما الصف يتدمج. التاريخ (`earn_ledger`, `earn_purchases`, `earn_owned`) بيتبع الصف الحقيقي، مش القبر.
- **كود الحساب** = `short_code` (٨ حروف كبيرة). الطريق الوحيد من غير سيرفر إن اللاعب يرجع حسابه هو `earn_restore` بالكود ده.
- **ربط الجهاز** = `device_hash` (هاش سر الجهاز `ar-earn-id` في المتصفح). ده اللي بيميّز صف عن صف. الاسم مش مفتاح: عشرات الصفوف بتشترك في نفس الاسم.
- `merged_into` بيشاور على الصف اللي استقبل الحساب. عشان ترجع حساب بالكود، الكود لازم يكون على صف حي.

## مثال حقيقي (2026-12-10)

- الصف الحي: `J3H4Y3UG` · Neno · 32270 coins · 286 gems · EG · 23 wins
- القبر: `KUC7N6FY` · `merged_into` = الصف الحي · المحفظة صفر · الـ ledger والـ purchases والـ owned اتنقلوا للصف الحي

## Before you write account or money code

- A live profile is `earn_players.merged_into is null`. Everything else is a tombstone.
- Every balance, gem or win total filters `merged_into is null`, or the account is counted twice.
- A tombstone never holds a wallet: coins, gems and race_wins are zeroed on merge. Ledger, purchases and owned rows follow the live row.
- The account code is `short_code`; `earn_restore` is the only path back without server access.
- The device binding is `device_hash`, derived from the browser's `ar-earn-id` secret. Name is not a key.
