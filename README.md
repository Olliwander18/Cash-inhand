# Cash in hand

A shared monthly budget for two people. Set how much money you have at the start of the month, log expenses by category, and the big number at the top shows the **cash left to spend**. It updates live on both phones.

- Plain HTML, CSS and JavaScript, with no build step.
- Data is stored in your own [Supabase](https://supabase.com) project, on the free plan.
- Email and password sign-in, with no email sending to set up. Only the emails you list can see or change anything.
- Installs on Android and iPhone home screens as an app, and shows the last-loaded numbers when offline.
- Every expense shows who added it, with the same name on both phones.
- Exports and imports CSV files, including the export from the earlier Claude-hosted version.

## Files

| Path | What it is |
|---|---|
| `index.html`, `css/app.css` | The app's screens and styles |
| `js/app.js` | Everything you see and tap |
| `js/store.js` | All Supabase calls (sign-in, reads, writes, live updates) |
| `js/config.js` | **Your project URL and key go here** |
| `supabase/schema.sql` | Tables and access rules. Run once in Supabase |
| `manifest.webmanifest`, `sw.js`, `icons/` | Make it installable and let it open offline |

## Setup (about 15 minutes)

### 1. Create the Supabase project
On supabase.com, create a new project. On the **Data access** step:
- **Enable Data API:** on
- **Grant API access to new tables automatically:** off. The setup script grants exactly what the app needs. Leaving it on also works.
- **Enable RLS on new tables automatically:** on

### 2. Create the two accounts and block everyone else
1. Go to **Authentication → Users → Add user → Create new user**.
2. Enter your email and **a password you'll remember**, at least 12 characters. Tick **Auto Confirm User** and create the user.
3. Do the same for your partner's email and password.
4. Go to **Authentication → Sign In / Providers**. Make sure **Email** is enabled, then turn **off** "Allow new users to sign up". Strangers then can't create an account.

The app signs in with these emails and passwords, so Supabase never needs to send an email. That means no SMTP setup and no email templates.

**Forgot a password?** In **Authentication → Users**, delete that user and create them again with a new password. Their expenses are safe: the app links expenses to the email address, not the account.

### 3. Create the tables
1. Open **SQL Editor → New query** and paste the whole of `supabase/schema.sql`.
2. **Before running it**, edit the last lines: replace the two example emails with your real ones, in lower case, and set the names to show in the app. For example:
   ```sql
   insert into public.members (email, display_name) values
     ('alex@example.com', 'Alex'),
     ('sam@example.com',  'Sam')
   ```
   Make these edits only in the SQL Editor. Don't commit your real emails to the repo, because it's public.
3. Click **Run**. It should finish with "Success. No rows returned".

### 4. Connect the app
1. In Supabase, open **Project Settings → API Keys** (or **API**). Copy the **Project URL** and the **anon** / **publishable** key.
2. Put them in `js/config.js`.

The anon/publishable key is designed to be public, because every browser receives it. The access rules from step 4 are what protect your data. **Never** put the `service_role` / secret key in this repo.

### 5. Put it online with GitHub Pages
GitHub Pages is free for public repos. Making the repo public shows the app's code, but not your data (see [Privacy](#privacy)).

1. Commit and push `js/config.js` with your Project URL and anon/publishable key (step 4).
2. On GitHub, go to **Settings → General → Danger Zone → Change visibility** and choose **Public**.
3. Go to **Settings → Pages**. Under **Build and deployment**, set **Source** to **Deploy from a branch**, **Branch** to `main`, and **Folder** to `/ (root)`, then click **Save**.
4. After a minute or two, the page shows your address: `https://<your-github-username>.github.io/<repo-name>/`.

Every push to `main` then updates the site automatically.

Prefer to keep the repo private? Use Netlify or Cloudflare Pages instead. Both are free, deploy from a private repo, and need no build command, with the publish folder set to the repo root.

### 6. Tell Supabase the address
In **Authentication → URL Configuration**, set **Site URL** to your new address, for example `https://<your-github-username>.github.io/<repo-name>/`. Sign-in works without it, but it keeps Supabase's settings tidy.

### 7. Install on your phones
1. Open the address in Chrome on Android (Safari on iPhone) and sign in with your email and password.
2. Chrome: tap the **⋮** menu, then **Install app** or **Add to Home screen**. Safari: tap **Share**, then **Add to Home Screen**.

### 8. Bring over data from the Claude version
1. In the old app, go to **Export → Download all months**. If the download is blocked, use **copy as CSV**, paste into a text file and save it as `.csv`.
2. In the new app, go to **Export and import → Import a CSV**.

Importing the same file twice adds nothing new. Budgets aren't in the file, so set each month's budget again.

## Everyday notes
- **Signing in** is rare: each phone stays signed in until you tap **Sign out**.
- **Free plan pausing:** Supabase may pause free projects that go unused for about a week. Everyday use keeps it awake. If it pauses, click **Restore** in the dashboard. Your data is kept.
- **Adding or removing a person:**
  1. Create their user with a password (step 2).
  2. In the SQL Editor, add them to the members list:
     ```sql
     insert into public.members (email, display_name) values ('new@person.com', 'Name');
     ```
  3. To remove someone, delete them from the list:
     ```sql
     delete from public.members where email = 'old@person.com';
     ```
     Then delete their user under **Authentication → Users**.
- **Backups:** **Download all months** gives you a full CSV at any time.

## Privacy

The repo and the site are public. Your data is not. Here is what anyone can see, and what they can't.

**Public:**
- The app's code, icons and fonts.
- `js/config.js`: your Supabase Project URL and anon/publishable key. That key is meant to be public, because every browser receives it. It can do nothing beyond what the access rules allow.

**Private:**
- **Budgets and expenses.** These are stored only in Supabase. Every read and write is checked against the members list (`supabase/schema.sql`). Signed-out visitors and signed-in strangers get nothing.
- **Your emails and names.** They live only in Supabase, in the members list and the sign-in users. Neither is in the repo, and the members list is readable only by members.

**Who the app talks to.** A visitor's browser contacts only this site and your Supabase project. Fonts and the Supabase library are served from this repo, so no font service or CDN sees visitors. A strict Content Security Policy in `index.html` blocks the page from contacting anywhere else, and `no-referrer` stops it from telling Supabase which page a request came from.

**On the phone.**
- The app keeps a copy of the current month on the device, so it can show numbers offline. **Sign out** erases that copy.
- The sign-in session is also stored on the device until you sign out.

**Things to keep out of the repo.** Real emails or names (add them only in the Supabase SQL Editor), the `service_role` / secret key, exported CSV files and database backups. The `.gitignore` blocks CSV files and `.env` files to help.

**Passwords.** Use a password you don't use anywhere else. Supabase slows down repeated wrong guesses, and a wrong email gets the same answer as a wrong password, so nobody can check whether an email has an account.

## Working on the code
Serve the folder locally and open `http://localhost:8000`:

```bash
python3 -m http.server 8000
```

After changing files that the offline cache stores, bump `CACHE` in `sw.js` (for example `cash-in-hand-v2`) so installed copies refresh.
