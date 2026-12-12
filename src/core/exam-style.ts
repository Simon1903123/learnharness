/**
 * The professor's trap patterns, by topic (Simone's fork) — written from
 * the course's exercise sets (patterns, not the exercises themselves).
 * `styleHintsFor` matches a slot's section title + excerpt and returns the
 * patterns that fit, most specific first; the exam prompt applies them on
 * top of the general trap rules.
 */

interface StyleRule {
	topic: string;
	match: RegExp;
	hint: string;
}

const RULES: readonly StyleRule[] = [
	// ── chapter 1: properties, attacks, risk ──
	{ topic: "security properties", match: /\b(c\.?i\.?a|confidentiality|integrity|availability|authenticity|accountability|non-repudiation|authori[sz]ation|authentication)\b/i,
		hint: "Scenario → property: describe a concrete situation (a PIN on a phone, a denied install by a logged-in normal user, checking whether stored data changed, a door card reader) and ask which property is implemented; distractors are the neighbouring properties. Card reader-style cases need TWO answers (authentication then authorization). Mutual authentication = every party authenticates to every other — not 'exchanging identity cards'." },
	{ topic: "authentication kinds", match: /\b(peer authentication|data origin|mutual)\b/i,
		hint: "Distinguish peer vs data-origin authentication and simple vs mutual: options that describe identifying a person (ID card) versus verifying evidence attached to the data that only the sender could create." },
	{ topic: "basic attacks", match: /\b(replay\w*|sniff\w*|spoof\w*|denial[- ]of[- ]service|dos\b|ddos|shadow server|hijack\w*|man[- ]in[- ]the[- ]middle|mitm)\b/i,
		hint: "Definition options that differ by one qualifier: replay works on data 'in clear OR protected' (not 'only in clear'); sniffing intercepts data 'in clear or protected' (modifying it is MITM, not sniffing); IP spoofing forges the SOURCE address (not the destination, not both). Countermeasure options: only 'never use the IP address as a credential' stops spoofing-based access; DoS has no direct countermeasure. DDoS = a master commanding daemons on compromised nodes against one victim." },
	{ topic: "MITM protection", match: /\b(mitm|man[- ]in[- ]the[- ]middle|hijack\w*|serialization|serialisation)\b/i,
		hint: "Lists of properties that differ by ONE item: protecting against MITM needs server authentication, data authentication, confidentiality, integrity AND serialization; an option missing one, or saying 'privacy' instead of 'confidentiality', is wrong." },
	{ topic: "risk analysis", match: /\b(asset\w*|vulnerabilit\w*|threat\w*|risk\w*|security control|countermeasure\w*|impact|probabilit\w*)\b/i,
		hint: "Definition options that differ by scope: assets are the ICT resources, data, people AND location used for the services offered; vulnerabilities include design, implementation, configuration, management AND unintentional events; a security control is adopted 'to reduce risks' (vs 'to protect against threats'); risk = value from impact and probability (not a cost, not an event). 'Which is NOT a purpose of risk analysis' (delegating responsibility)." },
	{ topic: "malware", match: /\b(malware\w*|virus\w*|worm\w*|trojan\w*|rootkit\w*|backdoor|ransomware|botnet\w*|zeus)\b/i,
		hint: "Near-identical definitions: a virus duplicates itself but is propagated involuntarily by humans; a worm propagates by itself and damages by saturating resources; a trojan looks like a valid program; a rootkit gives hidden privileged access. Ransomware: paying does not guarantee recovery; defence is offline/inverted, verified backups and knowing when the attack started (silent ransomware corrupts recent backups)." },
	{ topic: "security principles", match: /\b(least privilege|need[- ]to[- ]know|in depth|by design|by default)\b/i,
		hint: "Pairs that get confused: least privilege limits the OPERATIONS, need-to-know limits the DATA; by design = built in from the start, by default = active without the user switching it on. Give a scenario and ask which principle it violates." },
	{ topic: "window of exposure", match: /\b(window of exposure|0-day|zero[- ]day|patch)\b/i,
		hint: "The risk falls only when the patch is INSTALLED (not released, not announced); a 0-day is public or exploited with no fix yet. Order-the-phases or 'when does the risk decrease' questions." },
	{ topic: "social engineering", match: /\b(phishing\w*|pharming\w*|social engineering|whaling|spear)\b/i,
		hint: "Phishing lures the victim with a message; pharming redirects even when the correct address is typed (hosts file, DNS poisoning, DHCP). Spear phishing uses personal data, whaling targets executives." },

	// ── chapter 2: cryptography ──
	{ topic: "block cipher modes", match: /\b(ecb|cbc|ctr|cts|block cipher|mode of operation|initiali[sz]ation vector|\biv\b)\b/i,
		hint: "Long 'which statements are true' lists with SEVERAL true options (parallel encryption/decryption, random access, error propagation, IV use, swapping/deleting blocks detectable, known-plaintext resistance). Know per mode: ECB parallel both ways, random access, identical blocks encrypt identically; CBC decryption parallel/random access but encryption not, a lost block affects the next one only; CTR parallel both ways, no expansion, a modified block corrupts only itself." },
	{ topic: "ciphertext size", match: /\b(padding|aes-?\d+|block size|ciphertext length|ciphertext is)\b/i,
		hint: "Size calculation: AES block is 128 bits whatever the key length; CBC pads to the next block and adds a FULL block when the plaintext is already a multiple; the IV (one block) must also be transmitted; CTR and CTS do not expand. E.g. 50 B → 64 B ciphertext, 80 B transmitted; 32 B → 48 B in CBC, 32 B in CTR." },
	{ topic: "algorithm choice", match: /\b(aes|3des|des\b|chacha|rc4|key length|brute force)\b/i,
		hint: "Scenario choice under constraints (no extra disk space → no padding → CTS or a stream mode; speed; years of protection → key length) with distractors that do not exist (AES-512, ChaCha20-512) or are obsolete (DES, RC4, ECB). Why key lengths grow: processor power, not algorithm design." },
	{ topic: "asymmetric crypto", match: /\b(rsa|dsa|diffie|hellman|ecc|public key|private key|digital signature|key agreement)\b/i,
		hint: "Which key does what: signatures use the SENDER's private key; key transport encrypts with the RECEIVER's public key using RSA (not DSA). RSA rests on factoring; DH is asymmetric and used for key agreement; RSA's advantage over DSA is signature AND encryption. Unprotected public-key exchange: the damaging attack is MITM replacing the key, not reading or replaying it." },

	// ── chapter 2–3: integrity, MAC, certificates ──
	{ topic: "hash and MAC", match: /\b(hash\w*|digest\w*|sha|md5|collision\w*|hmac|cbc-mac|mac\b|keyed)\b/i,
		hint: "A digest sent next to the message protects nothing against an active attacker (he recomputes it) — 'none of the above' is a real answer; a digest kept in trusted storage does detect changes. A collision found in ~100,000 tries means the hash is NOT secure. HMAC = symmetric key + hash, gives authentication and integrity but NOT non-repudiation; CBC-MAC uses a block cipher. A MAC keyed with a public counter (HMAC(i, m)) gives nothing." },
	{ topic: "authenticated encryption", match: /\b(authenticated encryption|aead|encrypt-then|authenticate-then|gcm)\b/i,
		hint: "Composition questions: encrypt-then-MAC needs two keys and lets the receiver reject before decrypting; authenticated encryption gives confidentiality and integrity in ONE step with ONE key. Write-the-formulas problems should cover IV, two keys, MAC over IV and algorithm identifiers." },
	{ topic: "certificates", match: /\b(x\.?509|certificate\w*|certification authority|\bca\b|crl|ocsp|revok\w*)\b/i,
		hint: "Fine-grained distinctions: a CRL is issued by the CA (not necessarily a root CA); OCSP answers for one certificate at the CURRENT time (not a specified time); revocation happens when the PRIVATE key is compromised. Certificate contents: subject public key, CA signature with the CA's PRIVATE key, subject, issuer, validity — never the private key. Verification: check the signature, build the chain to a trusted root, check revocation of every non-root certificate." },
	{ topic: "write the formulas", match: /\b(hybrid|digital envelope|key transport|formulas?|pbkdf|protected for confidentiality|sign(ed|ature)? and encrypt|encrypt(ed|ion)? and (sign|mac))\b/i,
		hint: "Write-the-formulas problem: Alice sends P with given properties and agreed algorithms — the answer lists what is generated (K = random, IV = random(block)), computed (EK = RSA-enc(Bob.PK, K), C = AES-CBC-enc(K, IV, P), mac = HMAC(K2, …)) and sent, and what Bob does. Grade: random IV, algorithm identifiers sent and covered, separate keys, MAC verified before decrypting." },

	// ── chapter 3: authentication ──
	{ topic: "passwords and OTP", match: /\b(password\w*|otp|one-time|salt|dictionary|rainbow|pbkdf)\b/i,
		hint: "Advantages lists with several true options and traps: static passwords are simple and need no third party, but are NOT immune to sniffing, replay or MITM; OTPs make sniffing ineffective and stop replay, but NOT MITM. A salt is random and unpredictable, not secret. Dictionary attack = precomputed hashes of candidate words compared with a stolen hash." },
	{ topic: "challenge-response", match: /\b(challenge\w*|response|cra\b|token\w*|claimant|verifier)\b/i,
		hint: "Symmetric vs asymmetric CRA advantage lists: both resist sniffing and replay; symmetric is fast and needs no CA, but the verifier stores secrets; asymmetric means the verifier stores no secrets, but needs PKI, is slower and is exposed to involuntary signing/relay unless the verifier is authenticated." },
	{ topic: "authentication factors", match: /\b(factor\w*|biometric|what (you|a person) (know|has|is))\b/i,
		hint: "Factor questions: reusable passwords are the least expensive AND least secure; strength ordering of know/have/are." },

	// ── chapter 4: network access ──
	{ topic: "PPP / EAP / RADIUS", match: /\b(ppp|pap|chap|eap|radius|diameter|nas\b|802\.1x|supplicant|authenticator)\b/i,
		hint: "Who talks to whom: PAP/CHAP/EAP run between user and NAS; RADIUS runs between NAS (or AP) and the authentication server — never user-NAS. EAP works at L2, before IP exists, over any L2 (PPP, 802.11, 802.3); an EAP method carries a specific authentication protocol; new EAP methods need NO change on the AP. RADIUS: requests and responses protected with a keyed digest (not signatures); only the password is masked with an XOR; response replay is prevented by the Request Authenticator; the NAS–server secret is what a malicious user does not know." },

	// ── chapter 5: firewalls / IDS ──
	{ topic: "firewalls", match: /\b(firewall\w*|packet filter|screened|dual-homed|bastion|dmz|default[- ]deny|allowlist|proxy)\b/i,
		hint: "The three commandments (single contact point, only authorized traffic, the firewall itself secure) — 'raises alarms' or 'creates tunnels' are distractors. Default-deny = everything denied, admin lists the few allowed services. Architecture questions: which statements hold for packet filter / dual-homed / screened host / screened subnet (two packet filters, possibly different vendors; one bug does not expose the inside)." },
	{ topic: "IDS", match: /\b(ids\b|ips\b|intrusion\w*|anomaly|signature-based|honeypot)\b/i,
		hint: "Pairs: anomaly vs misuse/signature detection (false positives vs unknown attacks), NIDS vs HIDS, IDS vs IPS (detect vs block inline)." },

	// ── chapter 6: VPN, IPsec, network attacks ──
	{ topic: "VPN types", match: /\b(vpn|ip in ip|tunnel\w*|private address)\b/i,
		hint: "Per VPN technique, which attacks remain: private addressing and plain IP-in-IP tunnels allow sniffing and injection by an attacker in the network or inside the operator; a secure IP tunnel stops sniffing, injection and replay, but NEVER DoS." },
	{ topic: "IPsec", match: /\b(ipsec|\bah\b|esp|spd|sad|security association|ike|isakmp|oakley|transport mode|tunnel mode)\b/i,
		hint: "Counting: SAs are one-directional and per protocol — AH+ESP between two nodes needs 4 SAs and 2 SPs on each node. SPD = rules on header fields deciding whether IPsec applies; SAD = algorithms and keys. Replay protection is partial: sequence number in AH/ESP plus a sliding window (packets outside are dropped). IKE = ISAKMP + OAKLEY, first an SA protecting the negotiation. End-to-end ESP blinds internal IDS/monitoring and loads hosts; basic VPN loads the gateway." },
	{ topic: "service protocol attacks", match: /\b(dhcp|icmp|arp|syn flood|dns|smurf|ping|poison\w*)\b/i,
		hint: "Why-questions with several true causes: DHCP responses are unauthenticated and requests are broadcast (encryption is irrelevant — the data is not secret); ARP poisoning works because responses are unauthenticated; SYN flooding works because the server allocates state on SYN (SYN cookies defend). ICMP: smurfing and ping flood via echo, MITM via redirect, DoS via source quench. DNS: shadow server, cache poisoning, privacy of queries." },

	// ── chapter 7: TLS and applications ──
	{ topic: "TLS", match: /\b(tls|ssl|handshake\w*|record protocol|cipher suite|forward secrecy|master secret|premaster)\b/i,
		hint: "Options differing by one technical detail: TLS works at session level; peer authentication = certificate PLUS answering an asymmetric challenge (sending the certificate alone is not enough); the MAC key is DERIVED from the master secret and is per direction (not the master secret itself); replay protection uses an IMPLICIT sequence number (not a TCP field, not ACKs); PFS needs ephemeral DH. TLS 1.2 may use authenticate-then-encrypt, encrypt-then-MAC or AEAD; 1.3 only AEAD." },
	{ topic: "web and payments", match: /\b(http|cookie\w*|session id|basic auth|digest auth|payment\w*|3-?d ?secure|psd2|sca\b|pci)\b/i,
		hint: "Pairs and scenario traps on HTTP authentication schemes (basic sends the password base64 — not encrypted; digest uses a nonce), cookies vs session IDs, and payment-security mechanisms; ask which property each actually provides." },
];

/** The trap patterns that fit a slot, most specific first (at most `limit`). */
export function styleHintsFor(title: string, excerpt: string, limit = 3): string[] {
	const titleHits: string[] = [];
	const textHits: string[] = [];
	for (const rule of RULES) {
		if (rule.match.test(title)) titleHits.push(rule.hint);
		// In the body a single passing mention is noise: need two.
		else if ((excerpt.match(new RegExp(rule.match.source, "gi")) ?? []).length >= 2) textHits.push(rule.hint);
	}
	return [...titleHits, ...textHits].slice(0, limit);
}

/** Topic names covered by the pattern bank (for tests and the prompt). */
export const STYLE_TOPICS: readonly string[] = RULES.map((r) => r.topic);
