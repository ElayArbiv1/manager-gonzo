# manager-gonzo

## קניות לדירה

רשימת קניות משותפת לאיליי וחיים, מתארחת ב-Netlify.

- רשימה משותפת שמסתנכרנת בין כל המכשירים (מתעדכנת כל כמה שניות). לכל פריט יש שיוך: משותף (ברירת המחדל), איליי או חיים. יש גם כמויות.
- סריקת קבלה: מצלמים, Claude קורא את השורות, מתאים אותן לפריטים ברשימה ומשייך כל מחיר לפי הפריט. לפני השמירה אפשר לתקן הכול.
- סיכום עלויות: לכל קנייה יש פירוט איליי / חיים / משותף, והחלק של כל אחד (המשותף מתחלק חצי-חצי). יש גם מאזן כולל של מי חייב למי.

### מבנה

| נתיב | מה יש בו |
|---|---|
| `public/` | הדף (`index.html`, `app.js`) |
| `netlify/functions/state.mjs` | `GET/POST /api/state`: הרשימה והקניות, שמורים ב-Netlify Blobs |
| `netlify/functions/scan.mjs` | `POST /api/scan`: שולח את תמונת הקבלה ל-Claude ומחזיר את השורות |
| `netlify/lib/shared.mjs` | בדיקת קוד הכניסה, ניקוי נתונים והחלת שינויים |

### פריסה ב-Netlify

1. ב-Netlify: **Add new project → Import an existing project → GitHub**, ובוחרים את `manager-gonzo`. את ה-branch בוחרים לפי מה שמוזג (`main` או ה-branch של העבודה). אין צורך בפקודת build: `netlify.toml` כבר מגדיר הכול.
2. ב-**Project configuration → Environment variables** מוסיפים שני משתנים:
   - `APP_PASSCODE`: קוד כניסה משותף לשניכם. בלעדיו האתר לא עובד.
   - `ANTHROPIC_API_KEY`: מפתח API של Claude מ-console.anthropic.com. הוא נדרש רק לסריקת קבלות, וכל סריקה נספרת על החשבון שלו.
3. **Deploys → Trigger deploy**. מכאן כל push ל-branch מפרסם גרסה חדשה אוטומטית.
4. בטלפון: פותחים את כתובת האתר, מזינים את הקוד, ו"הוספה למסך הבית".
