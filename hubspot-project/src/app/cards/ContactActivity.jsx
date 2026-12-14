import React, { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Divider,
  EmptyState,
  Flex,
  Heading,
  Link,
  LoadingSpinner,
  Tag,
  Text,
  hubspot,
} from "@hubspot/ui-extensions";

// Must match BASE_URL on the Nuage Call server and permittedUrls in app-hsmeta.json.
const APP_BASE_URL = "https://call.nuageconcepts.com";

hubspot.extend(({ context, actions }) => <ContactActivity context={context} actions={actions} />);

function formatWhen(value) {
  const d = new Date(value);
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function formatDuration(seconds) {
  const s = Number(seconds) || 0;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function ContactActivity({ context, actions }) {
  const [contact, setContact] = useState(null);
  const [result, setResult] = useState({ loading: true });

  useEffect(() => {
    actions
      .fetchCrmObjectProperties(["phone", "mobilephone", "firstname", "lastname", "company", "email", "jobtitle"])
      .then(setContact)
      .catch(() => setResult({ loading: false, error: "Could not read this contact's phone numbers." }));
  }, []);

  const load = () => {
    if (!contact) return;
    setResult({ loading: true });
    // The record id and name also tell the Nuage Call calling window which
    // contact is open, so it can offer to call them.
    const params = {
      phone: contact.phone,
      mobilephone: contact.mobilephone,
      objectId: context?.crm?.objectId,
      firstname: contact.firstname,
      lastname: contact.lastname,
      company: contact.company,
      email: contact.email,
      jobtitle: contact.jobtitle,
    };
    const query = Object.entries(params)
      .map(([k, v]) => `${k}=${encodeURIComponent(v == null ? "" : String(v))}`)
      .join("&");
    // hubspot.fetch signs the request and appends portalId/userId/userEmail.
    hubspot
      .fetch(`${APP_BASE_URL}/api/hubspot/ext/contact-activity?${query}`, { method: "GET" })
      .then((response) => response.json())
      .then((data) => setResult({ loading: false, data }))
      .catch(() => setResult({ loading: false, error: "Nuage Call is unreachable right now." }));
  };

  useEffect(load, [contact]);

  if (result.loading) return <LoadingSpinner label="Loading Nuage Call activity" />;
  if (result.error) return <Alert title="Nuage Call" variant="error">{result.error}</Alert>;

  const { data } = result;
  if (data.status === "not_installed" || data.status === "missing_portal") {
    return (
      <Alert title="Finish setting up Nuage Call" variant="warning">
        A HubSpot super admin needs to connect this account.{" "}
        <Link href={`${APP_BASE_URL}/api/auth/hubspot`}>Connect Nuage Call</Link>
      </Alert>
    );
  }
  if (data.status === "not_linked") {
    return (
      <Alert title="Sign in to Nuage Call" variant="info">
        Sign in once with your HubSpot account to see calls and texts here.{" "}
        <Link href={`${APP_BASE_URL}/api/auth/hubspot`}>Sign in</Link>
      </Alert>
    );
  }

  const phone = contact?.mobilephone || contact?.phone || "";
  const name = [contact?.firstname, contact?.lastname].filter(Boolean).join(" ") || phone;
  const nothing = !data.calls.length && !data.texts.length && !data.voicemails.length;

  return (
    <Flex direction="column" gap="sm">
      <Flex gap="sm">
        <Button
          variant="primary"
          size="sm"
          disabled={!phone}
          onClick={() =>
            actions.openIframeModal({
              uri: `${APP_BASE_URL}/hubspot/sms?phone=${encodeURIComponent(phone)}&name=${encodeURIComponent(name)}`,
              height: 640,
              width: 440,
              title: `Text ${name}`,
            })
          }
        >
          Send text
        </Button>
        <Button size="sm" variant="secondary" onClick={load}>Refresh</Button>
      </Flex>
      {!phone && <Text variant="microcopy">Add a phone number to this contact to call or text with Nuage Call.</Text>}

      {nothing && (
        <EmptyState title="No Nuage Call activity yet" layout="vertical" reverseOrder>
          <Text>Calls placed with the HubSpot dialer and texts sent from Nuage Call will show up here.</Text>
        </EmptyState>
      )}

      {data.texts.length > 0 && (
        <>
          <Heading>Recent texts</Heading>
          {data.texts.slice(0, 5).map((m) => (
            <Flex key={m.id} direction="column">
              <Text variant="microcopy">
                {m.direction === "outbound" ? "Sent" : "Received"} · {formatWhen(m.timestamp)}
              </Text>
              <Text truncate>{m.body || "(media)"}</Text>
            </Flex>
          ))}
          <Divider />
        </>
      )}

      {data.calls.length > 0 && (
        <>
          <Heading>Recent calls</Heading>
          {data.calls.slice(0, 5).map((c) => (
            <Flex key={c.id} justify="between" align="center">
              <Text>
                {c.direction === "inbound" ? "Inbound" : "Outbound"} · {formatWhen(c.timestamp)}
              </Text>
              <Tag variant={c.status === "completed" ? "success" : "default"}>
                {c.status === "completed" ? formatDuration(c.durationSeconds) : c.status}
              </Tag>
            </Flex>
          ))}
          <Divider />
        </>
      )}

      {data.voicemails.length > 0 && (
        <>
          <Heading>Voicemails</Heading>
          {data.voicemails.map((v) => (
            <Flex key={v.id} direction="column">
              <Text variant="microcopy">{formatWhen(v.timestamp)} · {formatDuration(v.durationSeconds)}</Text>
              {v.transcription && <Text truncate>{v.transcription}</Text>}
            </Flex>
          ))}
        </>
      )}

      <Link href={`${APP_BASE_URL}/sms`}>Open Nuage Call</Link>
    </Flex>
  );
}
