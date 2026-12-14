import type { IvrFlow, IvrNode, IvrEdge } from '@shared/schema';

export interface ValidationError {
  nodeId: string;
  nodeLabel: string;
  nodeType: string;
  missingEvents: string[];
}

export function validateFlowForStudioDeployment(
  nodes: IvrNode[],
  edges: IvrEdge[]
): { valid: boolean; errors: ValidationError[] } {
  const errors: ValidationError[] = [];
  const edgesBySource = new Map<string, IvrEdge[]>();
  
  edges.forEach(edge => {
    const existing = edgesBySource.get(edge.sourceNodeId) || [];
    existing.push(edge);
    edgesBySource.set(edge.sourceNodeId, existing);
  });

  const requiredEventsByNodeType: Record<string, string[]> = {
    forward: ['answered'],
    queue: ['callCompleted'],
    voicemail: ['recordingComplete'],
  };

  nodes.forEach(node => {
    const requiredEvents = requiredEventsByNodeType[node.nodeType];
    if (!requiredEvents) return;

    const nodeEdges = edgesBySource.get(node.id) || [];
    const mappedEvents = new Set(
      nodeEdges
        .map(e => e.eventType)
        .filter((et): et is string => et !== null && et !== undefined)
    );

    const missingEvents = requiredEvents.filter(event => !mappedEvents.has(event));
    
    if (missingEvents.length > 0) {
      errors.push({
        nodeId: node.id,
        nodeLabel: node.label,
        nodeType: node.nodeType,
        missingEvents
      });
    }
  });

  return {
    valid: errors.length === 0,
    errors
  };
}

interface StudioFlowState {
  name: string;
  type: string;
  transitions?: Array<{
    event?: string;
    conditions?: Array<{
      friendly_name: string;
      arguments: string[];
      type: string;
      value: string;
    }>;
    next?: string;
  }>;
  properties?: Record<string, any>;
}

interface StudioFlowDefinition {
  description: string;
  states: StudioFlowState[];
  initial_state: string;
  flags?: {
    allow_concurrent_calls: boolean;
  };
}


function getEdgeByEventType(edges: IvrEdge[], eventType: string): IvrEdge | undefined {
  return edges.find(e => e.eventType === eventType);
}

function getTargetStateName(edge: IvrEdge | undefined, nodeMap: Map<string, IvrNode>): string | undefined {
  if (!edge) return undefined;
  const targetNode = nodeMap.get(edge.targetNodeId);
  if (!targetNode) return undefined;
  return `state_${targetNode.id.replace(/-/g, '_')}`;
}

export function convertIvrFlowToStudioFlow(
  flow: IvrFlow,
  nodes: IvrNode[],
  edges: IvrEdge[],
  baseUrl?: string,
  phoneToSipClientMap?: Map<string, string>
): StudioFlowDefinition {
  const states: StudioFlowState[] = [];
  const nodeMap = new Map(nodes.map(n => [n.id, n]));
  const edgesBySource = new Map<string, IvrEdge[]>();
  // Map from original voicemail state name to greeting state name
  // Used to redirect transitions to voicemail nodes to their greeting states
  const voicemailGreetingMap = new Map<string, string>();
  
  edges.forEach(edge => {
    const existing = edgesBySource.get(edge.sourceNodeId) || [];
    existing.push(edge);
    edgesBySource.set(edge.sourceNodeId, existing);
  });

  const startNode = nodes.find(n => n.nodeType === 'start');
  if (!startNode) {
    throw new Error('Flow must have a start node');
  }

  const trigger: StudioFlowState = {
    name: 'Trigger',
    type: 'trigger',
    transitions: [],
    properties: {
      offset: {
        x: 0,
        y: 0
      }
    }
  };

  const startEdges = edgesBySource.get(startNode.id) || [];
  if (startEdges.length > 0) {
    const firstEdge = startEdges[0];
    const targetNode = nodeMap.get(firstEdge.targetNodeId);
    if (targetNode) {
      trigger.transitions = [
        {
          event: 'incomingMessage',
        },
        {
          event: 'incomingCall',
          next: `state_${targetNode.id.replace(/-/g, '_')}`
        },
        {
          event: 'incomingRequest',
          next: `state_${targetNode.id.replace(/-/g, '_')}`
        }
      ];
    }
  }

  states.push(trigger);

  nodes.forEach(node => {
    if (node.nodeType === 'start') return;

    const stateName = `state_${node.id.replace(/-/g, '_')}`;
    const nodeEdges = edgesBySource.get(node.id) || [];

    switch (node.nodeType) {
      case 'menu': {
        const config = node.config as any;
        const timeout = Number(config.timeout) || 5;
        const splitStateName = `${stateName}_split`;
        
        // Create the Gather widget - collects input and transitions to Split
        const menuState: StudioFlowState = {
          name: stateName,
          type: 'gather-input-on-call',
          properties: {
            voice: config.voice || 'Polly.Joanna',
            speech_timeout: String(timeout),
            offset: {
              x: Number(node.positionX) || 0,
              y: Number(node.positionY) || 0
            },
            loop: 1,
            finish_on_key: '#',
            say: config.prompt || 'Please make a selection',
            language: 'en-US',
            stop_gather: false,
            gather_language: 'en',
            profanity_filter: 'true',
            timeout
          },
          transitions: [
            {
              event: 'keypress',
              next: splitStateName
            },
            {
              event: 'speech',
              next: splitStateName
            }
          ]
        };
        
        // Create the Split Based On widget - evaluates digits and routes
        const splitState: StudioFlowState = {
          name: splitStateName,
          type: 'split-based-on',
          properties: {
            input: `{{widgets.${stateName}.Digits}}`,
            offset: {
              x: (Number(node.positionX) || 0) + 200,
              y: Number(node.positionY) || 0
            }
          },
          transitions: []
        };

        // Add transitions for each menu option
        nodeEdges.forEach(edge => {
          const targetNode = nodeMap.get(edge.targetNodeId);
          if (targetNode && edge.label && targetNode.nodeType !== 'hangup') {
            splitState.transitions?.push({
              event: 'match',
              conditions: [
                {
                  friendly_name: edge.label,
                  arguments: [`{{widgets.${stateName}.Digits}}`],
                  type: 'equal_to',
                  value: edge.label
                }
              ],
              next: `state_${targetNode.id.replace(/-/g, '_')}`
            });
          }
        });

        // Add timeout transition to the gather widget
        const timeoutEdge = getEdgeByEventType(nodeEdges, 'timeout');
        if (timeoutEdge) {
          const targetNode = nodeMap.get(timeoutEdge.targetNodeId);
          if (targetNode && targetNode.nodeType !== 'hangup') {
            menuState.transitions?.push({
              event: 'timeout',
              next: `state_${targetNode.id.replace(/-/g, '_')}`
            });
          }
        }
        
        // Add noMatch fallback - replay menu
        splitState.transitions?.push({
          event: 'noMatch',
          next: stateName
        });

        states.push(menuState);
        states.push(splitState);
        break;
      }

      case 'prompt': {
        const config = node.config as any;
        const promptState: StudioFlowState = {
          name: stateName,
          type: 'say-play',
          properties: {
            voice: config.voice || 'Polly.Joanna',
            offset: {
              x: Number(node.positionX) || 0,
              y: Number(node.positionY) || 0
            },
            loop: 1,
            say: config.message || '',
            language: 'en-US'
          },
          transitions: []
        };

        if (nodeEdges.length > 0) {
          const firstEdge = nodeEdges[0];
          const targetNode = nodeMap.get(firstEdge.targetNodeId);
          if (targetNode && targetNode.nodeType !== 'hangup') {
            promptState.transitions = [
              {
                event: 'audioComplete',
                next: `state_${targetNode.id.replace(/-/g, '_')}`
              }
            ];
          }
        }

        states.push(promptState);
        break;
      }

      case 'forward': {
        const config = node.config as any;
        let destination = config.phoneNumber || config.sipClient || '';
        let isSipClient = destination.startsWith('client:') || destination.startsWith('user_');
        
        // If we have a phone-to-SIP mapping and this is a phone number, convert to SIP client
        // This ensures calls to Twilio numbers go to softphone clients instead of triggering webhooks
        if (phoneToSipClientMap && destination && !isSipClient) {
          const sipClient = phoneToSipClientMap.get(destination);
          if (sipClient) {
            console.log(`[IVR Deploy] Converting phone ${destination} to SIP client ${sipClient}`);
            destination = sipClient;
            isSipClient = true; // Mark as SIP client since we converted it
          }
        }
        
        // SIP clients use noun: 'client', phone numbers use noun: 'number'
        const noun = isSipClient ? 'client' : 'number';
        const to = destination.startsWith('client:') ? destination.replace('client:', '') : destination;
        
        const forwardState: StudioFlowState = {
          name: stateName,
          type: 'connect-call-to',
          properties: {
            offset: {
              x: Number(node.positionX) || 0,
              y: Number(node.positionY) || 0
            },
            caller_id: config.callerId || '{{trigger.call.From}}',
            noun: noun,
            to: to,
            timeout: 30
          },
          transitions: []
        };

        // Find fallback node - first look for explicit edges, then any edge as default
        let fallbackTargetState: string | null = null;
        
        // Check for any voicemail node connected as fallback
        const fallbackEdge = nodeEdges.find(edge => {
          const targetNode = nodeMap.get(edge.targetNodeId);
          return targetNode && targetNode.nodeType === 'voicemail';
        }) || nodeEdges[0]; // Fall back to first edge if no voicemail
        
        if (fallbackEdge) {
          const targetNode = nodeMap.get(fallbackEdge.targetNodeId);
          if (targetNode && targetNode.nodeType !== 'hangup') {
            fallbackTargetState = `state_${targetNode.id.replace(/-/g, '_')}`;
          }
        }

        // Twilio Studio connect-call-to widget ONLY supports these events:
        // - callCompleted ("Connected Call Ended"): fires for ALL call endings including:
        //   * Call failed (SIP client not registered, busy, no answer)
        //   * Timeout before connection
        //   * Connected party hung up
        // - hangup ("Caller Hung Up"): fires ONLY when the original caller hangs up
        
        // Find the fallback target for failure cases from IVR edges
        let failureTarget: string | null = null;
        const failureEvents = ['noAnswer', 'busy', 'failed', 'hangup'];
        
        for (const eventType of failureEvents) {
          const edge = getEdgeByEventType(nodeEdges, eventType);
          if (edge) {
            const targetNode = nodeMap.get(edge.targetNodeId);
            if (targetNode && targetNode.nodeType !== 'hangup') {
              failureTarget = `state_${targetNode.id.replace(/-/g, '_')}`;
              break;
            }
          }
        }
        
        // Use fallback if no explicit failure edge found
        if (!failureTarget && fallbackTargetState) {
          failureTarget = fallbackTargetState;
        }
        
        // Add callCompleted transition for failure cases
        // In Twilio Studio, 'callCompleted' fires for ALL call endings including failures
        if (failureTarget) {
          forwardState.transitions!.push({
            event: 'callCompleted',
            next: failureTarget
          });
        }
        
        // Also add hangup transition to same target (in case caller hangs up during connection)
        if (failureTarget) {
          forwardState.transitions!.push({
            event: 'hangup',
            next: failureTarget
          });
        }

        states.push(forwardState);
        break;
      }

      case 'voicemail': {
        const config = node.config as any;
        // Build per-node callback URL with voicemailBoxId: /api/ivr/recording/:flowId/:nodeId?voicemailBoxId=xxx
        let recordingCallbackUrl = baseUrl 
          ? `${baseUrl}/api/ivr/recording/${flow.id}/${node.id}`
          : (config.recordingCallback || '');
        
        // Include voicemailBoxId in callback URL so webhook knows which box to store recording in
        if (config.voicemailBoxId && recordingCallbackUrl) {
          recordingCallbackUrl += `?voicemailBoxId=${config.voicemailBoxId}`;
        }
        
        // Get the voicemail greeting from the node config
        const voicemailGreeting = config.prompt || 'Please leave a message after the tone.';
        
        // Create a greeting state name that will be used as the entry point
        const greetingStateName = `${stateName}_greeting`;
        const recordStateName = `${stateName}_record`;
        
        // First, create a Say/Play widget to speak the greeting
        // This is required because Twilio's record-voicemail widget doesn't have a "say" property
        const greetingState: StudioFlowState = {
          name: greetingStateName,
          type: 'say-play',
          properties: {
            voice: 'Polly.Joanna',
            offset: {
              x: (Number(node.positionX) || 0) - 150,
              y: Number(node.positionY) || 0
            },
            loop: 1,
            say: voicemailGreeting,
            language: 'en-US'
          },
          transitions: [
            {
              event: 'audioComplete',
              next: recordStateName
            }
          ]
        };
        
        // Then create the record-voicemail widget
        const voicemailState: StudioFlowState = {
          name: recordStateName,
          type: 'record-voicemail',
          properties: {
            offset: {
              x: Number(node.positionX) || 0,
              y: Number(node.positionY) || 0
            },
            transcribe: true,
            transcription_callback_url: '',
            max_length: config.maxLength || 120,
            play_beep: 'true',
            finish_on_key: '',
            timeout: 5,
            trim: 'do-not-trim',
            recording_status_callback_url: recordingCallbackUrl
          },
          transitions: []
        };

        const eventMapping: Record<string, string> = {
          'recordingComplete': 'recordingComplete',
          'noAudioDetected': 'noAudio',
          'hangup': 'hangup'
        };

        Object.entries(eventMapping).forEach(([ourEvent, studioEvent]) => {
          const edge = getEdgeByEventType(nodeEdges, ourEvent);
          if (edge) {
            const targetNode = nodeMap.get(edge.targetNodeId);
            if (targetNode && targetNode.nodeType !== 'hangup') {
              // Add transition ONLY if target is NOT a hangup node
              // Hangup nodes don't exist in Studio - flows end when there's no transition
              voicemailState.transitions!.push({
                event: studioEvent,
                next: `state_${targetNode.id.replace(/-/g, '_')}`
              });
            }
            // If target is hangup, don't add transition - flow will end naturally
          }
        });

        // Store the greeting state name for remapping (other states should point to greeting, not record)
        voicemailGreetingMap.set(stateName, greetingStateName);
        
        states.push(greetingState);
        states.push(voicemailState);
        break;
      }

      case 'queue': {
        const config = node.config as any;
        const queueState: StudioFlowState = {
          name: stateName,
          type: 'enqueue-call',
          properties: {
            offset: {
              x: Number(node.positionX) || 0,
              y: Number(node.positionY) || 0
            },
            queue_name: config.queueName || 'default',
            wait_url: config.waitUrl || '',
            wait_url_method: 'POST'
          },
          transitions: []
        };

        const eventMapping: Record<string, string> = {
          'callCompleted': 'callCompleted',
          'failedToEnqueue': 'hangup',
          'callAccepted': 'callCompleted',
          'callDequeued': 'callCompleted'
        };

        Object.entries(eventMapping).forEach(([ourEvent, studioEvent]) => {
          const edge = getEdgeByEventType(nodeEdges, ourEvent);
          if (edge) {
            const targetNode = nodeMap.get(edge.targetNodeId);
            if (targetNode && targetNode.nodeType !== 'hangup') {
              queueState.transitions!.push({
                event: studioEvent,
                next: `state_${targetNode.id.replace(/-/g, '_')}`
              });
            }
          }
        });

        states.push(queueState);
        break;
      }

      case 'hangup': {
        // Twilio Studio doesn't have a "hangup" widget type
        // Flows end naturally when there's no next transition
        // So we skip creating a state for hangup nodes
        break;
      }

      case 'condition': {
        const config = node.config as any;
        const conditionState: StudioFlowState = {
          name: stateName,
          type: 'split-based-on',
          properties: {
            offset: {
              x: Number(node.positionX) || 0,
              y: Number(node.positionY) || 0
            },
            input: config.variable || '{{trigger.call.From}}'
          },
          transitions: []
        };

        const defaultEdge: IvrEdge | undefined = nodeEdges.find(e => !e.condition);
        
        nodeEdges.forEach(edge => {
          const targetNode = nodeMap.get(edge.targetNodeId);
          if (targetNode && edge.condition && targetNode.nodeType !== 'hangup') {
            const condition = edge.condition as any;
            conditionState.transitions?.push({
              conditions: [
                {
                  friendly_name: edge.label || 'condition',
                  arguments: [config.variable || '{{trigger.call.From}}'],
                  type: condition.operator || 'equal_to',
                  value: condition.value || ''
                }
              ],
              next: `state_${targetNode.id.replace(/-/g, '_')}`
            });
          }
        });

        if (defaultEdge) {
          const targetNode = nodeMap.get(defaultEdge.targetNodeId);
          if (targetNode && targetNode.nodeType !== 'hangup') {
            conditionState.transitions?.push({
              next: `state_${targetNode.id.replace(/-/g, '_')}`
            });
          }
        }

        states.push(conditionState);
        break;
      }
    }
  });

  // Post-process: Remap any transitions pointing to voicemail states
  // to point to their greeting states instead
  if (voicemailGreetingMap.size > 0) {
    states.forEach(state => {
      if (state.transitions) {
        state.transitions.forEach(transition => {
          if (transition.next && voicemailGreetingMap.has(transition.next)) {
            transition.next = voicemailGreetingMap.get(transition.next)!;
          }
        });
      }
    });
  }

  return {
    description: flow.description || flow.name,
    states,
    initial_state: 'Trigger',
    flags: {
      allow_concurrent_calls: true
    }
  };
}
