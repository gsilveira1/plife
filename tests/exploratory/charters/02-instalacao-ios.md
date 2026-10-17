# Charter 02: Installation on iOS

Explore the installation of the client page on the home screen of an iPhone
with Safari on iOS 17 and iOS 18, and with the link opened from WhatsApp
to discover whether the client can install the page, keep the session, and train offline.

## Preparation

- An iPhone with Safari. One device with the latest iOS and, if possible, one with the previous major version.
- The link of a client sent through WhatsApp to that phone.
- The PIN of the client.

## Ideas to try

- Open the link from WhatsApp. It opens in an in-app browser. Can the client get to Safari? Does the page explain how?
- In Safari, follow the install prompt of the page. Is the text in pt-BR clear? Does the icon and the name come from the manifest of the link (`/v1/link/manifest.webmanifest`)?
- Open the installed app. Is the session of 30 days still valid, or does iOS ask for the PIN again?
- Put the phone in airplane mode and open the installed app. Does the sheet show? Can the client log a set?
- Keep the app closed for 8 days (or change the date of the phone). Does iOS clear the storage? Is the outbox lost?
- Rotate the phone. Use the biggest text size of iOS (Settings, Accessibility). Is the set control still usable with one thumb?
- Use VoiceOver on the PIN screen and on the set controls.
- Receive a new link after the trainer regenerated it. Does the old installed app explain what happened?

## Out of scope

- Android (charter 01).
- The anamnesis form (charter 03).
