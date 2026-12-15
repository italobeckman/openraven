# Security

Please report vulnerabilities privately: on the repository's **Security** tab, choose
**Report a vulnerability**. Do not open a public issue for them.

OpenRaven runs entirely in the browser. It talks only to the keyboard over WebHID,
has no server and no analytics, and keeps nothing outside the browser (backups in
`localStorage`) and the keyboard.

Things that count as security bugs here:

- any path that sends a command outside the allow-list in `web/js/hid.js`;
- any write that can reach the calibration area (DKS bank beyond 1008 bytes);
- a factory reset without the explicit confirmation flow;
- anything that loads code or data from a third-party origin.
