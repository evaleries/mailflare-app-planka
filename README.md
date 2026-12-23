# Planka

[![Version](https://img.shields.io/github/v/release/evaleries/mailflare-app-planka)](https://github.com/evaleries/mailflare-app-planka/releases)

Your [Planka](https://github.com/plankanban/planka) boards and cards in the app menu, and cards made from emails. An app for [Mailflare](https://github.com/coworkinc/mailflare).

![An open card with its description, tasks, members, labels and due date](screenshots/card.png)

<p>
<img src="screenshots/boards.png" width="49%" alt="A Planka board with cards in three lists">
<img src="screenshots/email.png" width="49%" alt="An open email that shows its Planka card, the list it is in and its due date">
<img src="screenshots/new-card.png" width="49%" alt="The form that makes a Planka card from an email">
<img src="screenshots/settings.png" width="49%" alt="The settings screen with the connection and the people">
</p>

- **Cards.** Open a card in a window and change everything on it: title, description, members, labels, due date, stopwatch, tasks, files, links and your own fields. Comment, mention people and see what happened before. Move, copy, archive, delete and restore cards.
- **Boards.** Drag cards between lists, search them, see only your own, and look through the archive and the trash. A red number shows what is new on a card for you.
- **From an email.** Press **Add to Planka** under the subject. The card gets the subject, the sender, a link back to the email and, if you like, its text. The whole conversation then shows the card, and it opens right there.
- **In the assistant.** Ask for your cards, or let it prepare a new one. You check and create it yourself.

Everybody works with their own Planka account, so they see and change only what Planka lets them.

## Install

It needs Mailflare 0.6.5 or later and Planka 2.1 or later on a public `https://` address.

### Install as the only app

1. Get the [Mailflare source](https://github.com/coworkinc/mailflare) and replace `mailflare.config.json` with:

   ```json
   {
     "entry": "mailflare-app-planka",
     "plugins": {
       "evaleries/mailflare-app-planka": "1.1.0",
       "app-email": "1.0.4",
       "app-contacts": "1.0.2",
       "app-drive": "1.0.3",
       "db-d1": "1.0.0",
       "storage-r2": "1.0.0",
       "email-cloudflare": "1.0.0"
     }
   }
   ```

   The Email app comes along because cards are made from emails. On a server of your own, use the database plugin you need instead of `db-d1`.

2. Build and deploy it as Mailflare's own guide describes. For Docker, clear `MAILFLARE_PLUGINS_PRESET` when building, so the image follows this list.
3. Open your Mailflare address, finish the setup and [connect Planka](#connect-planka). The app is at `/planka`.

### Add to an existing Mailflare

1. In your Mailflare's `mailflare.config.json`, add this line inside `plugins`:

   ```json
   "evaleries/mailflare-app-planka": "1.1.0"
   ```

   If `plugins` is empty, every official plugin is built. Add the ones you use first, or the new line would leave them out.

2. Rebuild or redeploy Mailflare. The build downloads the app.
3. [Connect Planka](#connect-planka), then open **Planka** in the app menu.

### Settings

| Setting | What it is |
| --- | --- |
| `PLUGIN_ENCRYPTION_KEY` | A long random text (16 characters or more) that encrypts the Planka keys. Without it, `MCP_ENCRYPTION_KEY` is used if you have one, and on Cloudflare and Vercel also `MAILFLARE_ENCRYPTION_KEY`. If you change it, connect Planka again |

## Connect Planka

Only the primary administrator of Mailflare can do this, once.

1. In Planka, open **Administration → Users**, press the pencil on your own row, then **API key → Create**. You must be an administrator there.
2. In Mailflare, open **Admin → Updates → Planka → Settings** and enter the address of your Planka and that key.

Everybody else needs no key. The first time they use Planka here, Mailflare finds the Planka account with the email address they sign in with and makes a key for it. Where the addresses differ, choose the account in the same settings screen.

Good to know:

- Mailflare keeps an administrator's key of your Planka, encrypted. Whoever has both your database and the encryption key could use it.
- Planka has one API key per account. If somebody already uses theirs elsewhere, Mailflare asks before it makes a new one.
- To shut somebody out, deactivate them in Planka. If you only delete their key, they get a new one the next time.
- Deleting a Mailflare account or disconnecting removes the keys made here from Planka.

What stays in Planka: making and changing projects, boards and lists, the fields of a whole board, and profile pictures. What others change there shows here within half a minute. A file can have up to 99 MB; add larger ones in Planka.

It does not turn incoming emails into cards by itself, and it does not send Planka's notifications.

## Work on it

Clone this repository into `packages/plugin-mailflare-app-planka` of a Mailflare checkout. A folder with `.git` is never replaced, and `mailflare.config.json` there has to name it without the owner: `"mailflare-app-planka": "1.1.0"`. Run the tests from Mailflare's folder:

```bash
node --test packages/plugin-mailflare-app-planka/tests/*.test.mjs
```

Planka is a project of its own and is not connected to this app.
