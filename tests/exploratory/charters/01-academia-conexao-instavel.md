# Charter 01: Gym with an unstable connection

Explore the client page (`/l/<token>`) during a workout
with an Android phone on a gym Wi-Fi that drops and comes back, and with mobile data off and on
to discover whether the client loses sets, sees stale data, or gets stuck.

## Preparation

- A client with an active sheet and a workout of 6 exercises on the preview app.
- The link and the PIN of that client.
- Android phone with Chrome. Install the page on the home screen first (charter 02 covers iOS).
- A way to cut the network: airplane mode, or a router that you can switch off.

## Ideas to try

- Unlock the link, then go offline before the sheet loads. What does the page show?
- Log three sets online, cut the network, log three more, restore the network. Are all six in the history? Is any set duplicated?
- Log a set while the network is slow (throttle to 2G in the browser tools). Tap the button twice. Count the sets.
- Lock the phone for ten minutes in the middle of a rest timer. Come back. Does the timer and the session still make sense?
- Finish the workout offline. Close the browser. Open it again online. Did the session sync?
- Let the trainer revoke the link while the client is offline. What happens when the client comes back online?
- Open the same link on two phones. Log sets on both.
- Watch the sync indicator (`syncStore`). Is it honest about what is pending?

## Out of scope

- The trainer area.
- iOS (charter 02).
