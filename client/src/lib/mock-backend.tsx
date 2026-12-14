import React, { createContext, useContext, useState, useEffect } from 'react';

// --- Types ---

export type Portal = {
  id: string;
  name: string;
  hubspot_portal_id: string;
  status: 'connected' | 'disconnected';
  client_id: string;
};

export type UserRole = 'admin' | 'agent';

export type User = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
};

export type PortalUser = {
  id: string;
  portal_id: string;
  internal_user_id: string;
  hubspot_owner_id: string;
};

export type NumberAssignment = {
  id: string;
  phone_number: string;
  user_id?: string;
  brand: string; // 'Globex' | 'Acme'
  is_team_number: boolean;
};

export type RoutingRule = {
  id: string;
  brand: string;
  priority: number;
  name: string;
  logic: string; // JSON string description for now
};

export type EventType = 'VOICE_IN' | 'VOICE_OUT' | 'SMS_IN' | 'SMS_OUT';

export type UsageLog = {
  id: string;
  portal_id: string;
  event_type: EventType;
  twilio_sid: string;
  duration_seconds?: number; // for voice
  segments?: number; // for SMS
  twilio_cost: number;
  billable_usage_cost: number;
  timestamp: string;
};

export type CallLog = {
  id: string;
  direction: 'inbound' | 'outbound';
  from_number: string;
  to_number: string;
  user_id?: string;
  portal_id: string;
  status: 'completed' | 'missed' | 'voicemail';
  timestamp: string;
};

// --- Initial Data ---

const INITIAL_PORTALS: Portal[] = [
  { id: 'p1', name: 'Globex', hubspot_portal_id: '1000001', status: 'connected', client_id: 'xxxxxxxx' },
  { id: 'p2', name: 'Acme', hubspot_portal_id: '1000002', status: 'connected', client_id: 'yyyyyyyy' },
];

const INITIAL_USERS: User[] = [
  { id: 'u1', name: 'Jane Doe', email: 'jane@example.com', role: 'admin' },
  { id: 'u2', name: 'John Smith', email: 'john@example.com', role: 'agent' },
  { id: 'u3', name: 'Alice Johnson', email: 'alice@example.com', role: 'agent' },
];

const INITIAL_PORTAL_USERS: PortalUser[] = [
  { id: 'pu1', portal_id: 'p1', internal_user_id: 'u1', hubspot_owner_id: 'HS_JANE_A' },
  { id: 'pu2', portal_id: 'p2', internal_user_id: 'u1', hubspot_owner_id: 'HS_JANE_B' },
  { id: 'pu3', portal_id: 'p1', internal_user_id: 'u2', hubspot_owner_id: 'HS_JOHN_A' },
  { id: 'pu4', portal_id: 'p2', internal_user_id: 'u2', hubspot_owner_id: 'HS_JOHN_B' },
];

const INITIAL_NUMBERS: NumberAssignment[] = [
  { id: 'n1', phone_number: '+15550001111', user_id: 'u1', brand: 'Globex', is_team_number: false },
  { id: 'n2', phone_number: '+15550002222', user_id: 'u2', brand: 'Acme', is_team_number: false },
  { id: 'n3', phone_number: '+15550003333', brand: 'Globex', is_team_number: true }, // Team number
];

const INITIAL_USAGE_LOGS: UsageLog[] = [
  { id: 'l1', portal_id: 'p1', event_type: 'VOICE_IN', twilio_sid: 'CA123', duration_seconds: 120, twilio_cost: 0.026, billable_usage_cost: 0.04, timestamp: new Date(Date.now() - 86400000).toISOString() },
  { id: 'l2', portal_id: 'p2', event_type: 'SMS_OUT', twilio_sid: 'SM456', segments: 1, twilio_cost: 0.0075, billable_usage_cost: 0.01, timestamp: new Date(Date.now() - 43200000).toISOString() },
];

// --- Context Definition ---

interface MockBackendContextType {
  portals: Portal[];
  addPortal: (portal: Omit<Portal, 'id'>) => void;
  
  users: User[];
  addUser: (user: Omit<User, 'id'>) => void;
  
  portalUsers: PortalUser[];
  updatePortalUserMapping: (mapping: PortalUser) => void;
  
  numbers: NumberAssignment[];
  assignNumber: (assignment: NumberAssignment) => void;
  
  usageLogs: UsageLog[];
  addUsageLog: (log: Omit<UsageLog, 'id'>) => void;

  // Billing Configuration
  licenseFee: number;
  setLicenseFee: (fee: number) => void;
  voiceMarkup: number; // Multiplier or Flat add? Let's assume flat rate per min for now as per user story
  setVoiceMarkup: (rate: number) => void;
  smsMarkup: number;
  setSmsMarkup: (rate: number) => void;
  billingMode: 'pass-through' | 'custom';
  setBillingMode: (mode: 'pass-through' | 'custom') => void;
}

const MockBackendContext = createContext<MockBackendContextType | undefined>(undefined);

export function MockBackendProvider({ children }: { children: React.ReactNode }) {
  const [portals, setPortals] = useState<Portal[]>(INITIAL_PORTALS);
  const [users, setUsers] = useState<User[]>(INITIAL_USERS);
  const [portalUsers, setPortalUsers] = useState<PortalUser[]>(INITIAL_PORTAL_USERS);
  const [numbers, setNumbers] = useState<NumberAssignment[]>(INITIAL_NUMBERS);
  const [usageLogs, setUsageLogs] = useState<UsageLog[]>(INITIAL_USAGE_LOGS);
  
  // Billing State
  const [licenseFee, setLicenseFee] = useState(500);
  const [voiceMarkup, setVoiceMarkup] = useState(0.05); // $0.05 per min
  const [smsMarkup, setSmsMarkup] = useState(0.02); // $0.02 per segment
  const [billingMode, setBillingMode] = useState<'pass-through' | 'custom'>('custom');

  const addPortal = (portal: Omit<Portal, 'id'>) => {
    setPortals([...portals, { ...portal, id: Math.random().toString(36).substr(2, 9) }]);
  };

  const addUser = (user: Omit<User, 'id'>) => {
    setUsers([...users, { ...user, id: Math.random().toString(36).substr(2, 9) }]);
  };

  const updatePortalUserMapping = (mapping: PortalUser) => {
    setPortalUsers(prev => {
      const existing = prev.find(p => p.id === mapping.id);
      if (existing) {
        return prev.map(p => p.id === mapping.id ? mapping : p);
      }
      return [...prev, { ...mapping, id: Math.random().toString(36).substr(2, 9) }];
    });
  };

  const assignNumber = (assignment: NumberAssignment) => {
     setNumbers(prev => {
       const exists = prev.find(n => n.id === assignment.id);
       if(exists) return prev.map(n => n.id === assignment.id ? assignment : n);
       return [...prev, { ...assignment, id: Math.random().toString(36).substr(2, 9) }];
     });
  };

  const addUsageLog = (log: Omit<UsageLog, 'id'>) => {
    setUsageLogs([...usageLogs, { ...log, id: Math.random().toString(36).substr(2, 9) }]);
  };

  return (
    <MockBackendContext.Provider value={{
      portals, addPortal,
      users, addUser,
      portalUsers, updatePortalUserMapping,
      numbers, assignNumber,
      usageLogs, addUsageLog,
      licenseFee, setLicenseFee,
      voiceMarkup, setVoiceMarkup,
      smsMarkup, setSmsMarkup,
      billingMode, setBillingMode
    }}>
      {children}
    </MockBackendContext.Provider>
  );
}

export function useMockBackend() {
  const context = useContext(MockBackendContext);
  if (context === undefined) {
    throw new Error('useMockBackend must be used within a MockBackendProvider');
  }
  return context;
}
