# Social auto-post for Chewing the Ceiling: plan (29 Nov 2026, not started)

gabriel's idea: a system that posts to the site's own socials (Instagram, Facebook, TikTok...) on a schedule, e.g. "track of the day", to drive traffic to the site.

## The rule it has to respect
The site's rules (TODO section 0): research only (nothing recorded ever picks what people hear or see), opt-in recording, and **the site connects people, it never recommends tracks**.
A daily post that *chooses* a track from recorded activity (most played, most highlighted) is a recommendation made from recorded data. Options that keep the rules:
1. **Hand-picked "Post of the day"**: gabriel (or an admin) picks the post; the system does everything else (image, caption, link, schedule). Fully compliant, about 30 seconds a day.
2. **Poster opts in**: a "feature my post" tick when posting; the system draws only from opted-in posts, in order or at random. Nobody's activity is used; the poster chose it.
3. **Newest post**, or a fixed rotation (e.g. each day's newest post by a different member). No judgement involved.
Not recommended without an explicit decision: "most played / most highlighted of the day".

## Pieces
- **Share image**: the post as a picture (mockup73.html): Instagram 1080x1350, Story/TikTok 1080x1920, link preview 1200x630. Made on the server from the post (cover, number, artist, title, the poster's line, address). Same image serves the "↗ share" menu's "save image" and the link previews.
- **Link previews (Open Graph)**: `/?post=<id>` currently shows the generic site preview when pasted into WhatsApp/Facebook. Needs a small server route that answers social crawlers with the post's title, cover and description (the front end is a single-page app, so crawlers see no post details today). Do this first: it makes every manual share look right.
- **Caption + schedule**: template caption ("Night Ferry, Marlow Quay. “…” chewingtheceiling.com/?post=57"), a daily time, a queue in the admin area (preview, approve, skip).
- **Posting**: per platform, see below.

## Platform realities (check current terms before building)
- **Instagram / Facebook**: posting through Meta's Graph API needs a Facebook Page, an Instagram business account linked to it, a Meta developer app and app review. Photo posts are straightforward once approved. No raw links in Instagram captions (so "link in bio").
- **TikTok**: the Content Posting API needs an app audit before posts can be public; photos/short videos only. A still image can be posted as a photo post.
- **X**: posting is available through a paid API tier.
- **Buffer / Later / Zapier**: a scheduling tool can do the actual posting from images + captions the site produces. Far less approval work; monthly cost.
- **Music rights**: post cover art, title and a link; do not put the audio in the post. A "playable embed" cannot live inside an image or an Instagram post.

## Suggested order
1. Open Graph previews for `/?post=` (small, helps every share today).
2. "Save image" on the share menu (server-made share image).
3. Admin "Post of the day" queue: pick a post, see the image and caption, copy or download. gabriel posts it by hand or through a scheduler.
4. Only then automate the posting itself, once the accounts exist and a platform/scheduler is chosen.

## Decisions needed from gabriel
- Which rule for choosing the post (1, 2 or 3 above)?
- Which platforms first, and do the Chewing the Ceiling accounts exist yet?
- Hand-post / scheduler (Buffer etc.), or build the API posting ourselves?
