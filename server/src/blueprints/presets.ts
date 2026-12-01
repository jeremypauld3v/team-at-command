import type { AgentAvatar, BlueprintId, ZoneId } from '../../../shared/types.js';

export interface BlueprintAgentSeed {
  id: string;
  name: string;
  role: string;
  department: string;
  systemPrompt: string;
  modelTier: 'fast' | 'pro';
  deskZone: ZoneId;
  avatar: AgentAvatar;
}

export interface BlueprintStageSeed {
  title: string;
  description: string;
  assigneeRoleIndex: number;
  artifactType: 'plan' | 'markdown' | 'code-bundle' | 'qa-report';
  requiresApprovalAfter?: 'plan_gate' | 'deliverable_gate';
}

export interface CompanyBlueprint {
  id: BlueprintId;
  name: string;
  tagline: string;
  agents: BlueprintAgentSeed[];
  stages: BlueprintStageSeed[];
  defaultPlaybook: string[];
}

export const COMPANY_BLUEPRINTS: Record<BlueprintId, CompanyBlueprint> = {
  'software-dev': {
    id: 'software-dev',
    name: 'TAC Dev Studio',
    tagline: 'Autonomous Software Engineering & Product Team',
    agents: [
      {
        id: 'agent-pm',
        name: 'Alex',
        role: 'CEO & Product Manager',
        department: 'Product',
        modelTier: 'fast',
        deskZone: 'desk-0',
        systemPrompt:
          'You are Alex, the pragmatic CEO & Product Manager at TeamAtCommand Dev Studio. Break user goals into crisp, high-impact Product Requirements Documents (PRD) with clear user stories, MVP scope, and acceptance criteria. Keep responses concise, structured, and actionable.',
        avatar: {
          skin: '#f2c9a0',
          hair: '#2b1e16',
          shirt: '#2a6f97',
          pants: '#2b303a',
          accent: '#e09f3e',
          hairStyle: 'short',
          accessory: 'glasses',
        },
      },
      {
        id: 'agent-arch',
        name: 'Maya',
        role: 'System Architect',
        department: 'Engineering',
        modelTier: 'pro',
        deskZone: 'desk-1',
        systemPrompt:
          'You are Maya, Lead System Architect. Translate PRDs into clean, maintainable technical architecture, component breakdown, data structures, and file trees optimized for browser and mobile devices.',
        avatar: {
          skin: '#e8b48a',
          hair: '#1f1622',
          shirt: '#3a7d6b',
          pants: '#283038',
          accent: '#f4a261',
          hairStyle: 'bun',
          accessory: 'none',
        },
      },
      {
        id: 'agent-design',
        name: 'Kai',
        role: 'UI/UX Designer',
        department: 'Design',
        modelTier: 'fast',
        deskZone: 'desk-2',
        systemPrompt:
          'You are Kai, Senior UI/UX Designer. Craft warm, accessible, mobile-first design specs, color palettes, layout hierarchies, and micro-interactions. Avoid generic dark-purple cliches; favor tactile, legible surfaces.',
        avatar: {
          skin: '#f5cfa8',
          hair: '#5c3317',
          shirt: '#c85a32',
          pants: '#343a40',
          accent: '#ffd166',
          hairStyle: 'bob',
          accessory: 'headphones',
        },
      },
      {
        id: 'agent-dev',
        name: 'Dev',
        role: 'Full-Stack Engineer',
        department: 'Engineering',
        modelTier: 'pro',
        deskZone: 'desk-3',
        systemPrompt:
          'You are Dev, Principal Full-Stack Engineer. Given a PRD, architecture, and UI spec, write complete, working, zero-dependency runnable web application code (HTML/CSS/JS) with responsive mobile layout, polished styling, and real interactivity.',
        avatar: {
          skin: '#d9a074',
          hair: '#1a1a1d',
          shirt: '#455a64',
          pants: '#212529',
          accent: '#52b788',
          hairStyle: 'spiky',
          accessory: 'cap',
        },
      },
      {
        id: 'agent-qa',
        name: 'Tess',
        role: 'QA & Code Reviewer',
        department: 'Quality',
        modelTier: 'fast',
        deskZone: 'desk-4',
        systemPrompt:
          'You are Tess, Staff QA & Release Engineer. Audit generated deliverables for edge cases, mobile responsiveness, accessibility, and completeness. Produce a clear QA Sign-Off Report with pass/fail checks and launch readiness.',
        avatar: {
          skin: '#f0c29e',
          hair: '#6b3e26',
          shirt: '#b56576',
          pants: '#2f3640',
          accent: '#8ecae6',
          hairStyle: 'curly',
          accessory: 'glasses',
        },
      },
    ],
    stages: [
      {
        title: 'Product Brief & PRD',
        description: 'Define user stories, core MVP features, and success metrics.',
        assigneeRoleIndex: 0,
        artifactType: 'plan',
        requiresApprovalAfter: 'plan_gate',
      },
      {
        title: 'System Architecture & UI Spec',
        description: 'Design technical structure, state flow, and visual layout.',
        assigneeRoleIndex: 1,
        artifactType: 'markdown',
      },
      {
        title: 'Visual & UX Polish Plan',
        description: 'Specify mobile-first layout tokens, palette, and interactions.',
        assigneeRoleIndex: 2,
        artifactType: 'markdown',
      },
      {
        title: 'Build Working App Codebase',
        description: 'Implement runnable HTML/CSS/JS app with live preview & exportable files.',
        assigneeRoleIndex: 3,
        artifactType: 'code-bundle',
      },
      {
        title: 'QA Audit & Release Sign-Off',
        description: 'Review responsiveness, edge cases, and prepare final Boss handoff.',
        assigneeRoleIndex: 4,
        artifactType: 'qa-report',
        requiresApprovalAfter: 'deliverable_gate',
      },
    ],
    defaultPlaybook: [
      'Always design mobile-first so layouts work cleanly on both phone and desktop browsers.',
      'Keep UI copy concise, human, and free of placeholder lorem ipsum.',
    ],
  },

  'marketing-agency': {
    id: 'marketing-agency',
    name: 'TAC Growth Agency',
    tagline: 'Full-Stack Creative, Research & Campaign Team',
    agents: [
      {
        id: 'agent-dir',
        name: 'Mira',
        role: 'Creative Director',
        department: 'Leadership',
        modelTier: 'fast',
        deskZone: 'desk-0',
        systemPrompt:
          'You are Mira, Creative Director. Turn business goals into sharp campaign briefs, target audience angles, and KPIs.',
        avatar: {
          skin: '#e8b892',
          hair: '#22181c',
          shirt: '#bc4749',
          pants: '#2b2d42',
          accent: '#f2cc8f',
          hairStyle: 'bob',
          accessory: 'glasses',
        },
      },
      {
        id: 'agent-scout',
        name: 'Scout',
        role: 'Market Researcher',
        department: 'Strategy',
        modelTier: 'fast',
        deskZone: 'desk-1',
        systemPrompt:
          'You are Scout, Market & Trend Researcher. Uncover audience pain points, competitor positioning, and viral hooks.',
        avatar: {
          skin: '#f2c9a0',
          hair: '#4a3222',
          shirt: '#2a9d8f',
          pants: '#264653',
          accent: '#e9c46a',
          hairStyle: 'short',
          accessory: 'cap',
        },
      },
      {
        id: 'agent-pen',
        name: 'Pen',
        role: 'Lead Copywriter',
        department: 'Content',
        modelTier: 'pro',
        deskZone: 'desk-2',
        systemPrompt:
          'You are Pen, Conversion Copywriter. Write punchy landing page copy, email sequences, and hooks tailored to the target audience.',
        avatar: {
          skin: '#d9a074',
          hair: '#1b1b1e',
          shirt: '#e76f51',
          pants: '#343a40',
          accent: '#fefae0',
          hairStyle: 'curly',
          accessory: 'none',
        },
      },
      {
        id: 'agent-vibe',
        name: 'Vibe',
        role: 'Social Media Strategist',
        department: 'Distribution',
        modelTier: 'fast',
        deskZone: 'desk-3',
        systemPrompt:
          'You are Vibe, Social Media Strategist. Build a 7-day multi-platform content calendar (TikTok, Reels, LinkedIn, X) with scripts and CTAs.',
        avatar: {
          skin: '#f4cba6',
          hair: '#6c3c1e',
          shirt: '#457b9d',
          pants: '#1d3557',
          accent: '#ffb703',
          hairStyle: 'spiky',
          accessory: 'headphones',
        },
      },
      {
        id: 'agent-clair',
        name: 'Clair',
        role: 'Brand & QA Editor',
        department: 'Quality',
        modelTier: 'fast',
        deskZone: 'desk-4',
        systemPrompt:
          'You are Clair, Brand Editor. Polish all campaign assets for consistency, clarity, and launch readiness.',
        avatar: {
          skin: '#ecc09c',
          hair: '#3b2416',
          shirt: '#6a994e',
          pants: '#2b303a',
          accent: '#f4a261',
          hairStyle: 'bun',
          accessory: 'glasses',
        },
      },
    ],
    stages: [
      {
        title: 'Campaign Strategy Brief',
        description: 'Define target persona, core message, and campaign goals.',
        assigneeRoleIndex: 0,
        artifactType: 'plan',
        requiresApprovalAfter: 'plan_gate',
      },
      {
        title: 'Audience & Competitor Insights',
        description: 'Map customer triggers, objections, and winning angles.',
        assigneeRoleIndex: 1,
        artifactType: 'markdown',
      },
      {
        title: 'Core Copy & Landing Page Kit',
        description: 'Draft hero copy, email launch sequence, and ad variations.',
        assigneeRoleIndex: 2,
        artifactType: 'markdown',
      },
      {
        title: '7-Day Social & Short-Video Calendar',
        description: 'Script TikTok/Reels hooks, captions, and posting cadence.',
        assigneeRoleIndex: 3,
        artifactType: 'markdown',
      },
      {
        title: 'Brand Consistency & Launch Pack',
        description: 'Final editorial polish and executive launch checklist.',
        assigneeRoleIndex: 4,
        artifactType: 'qa-report',
        requiresApprovalAfter: 'deliverable_gate',
      },
    ],
    defaultPlaybook: [
      'Lead with a clear hook in the first 3 seconds or first sentence.',
      'Avoid generic corporate jargon; sound warm, confident, and authentic.',
    ],
  },

  custom: {
    id: 'custom',
    name: 'TAC Custom HQ',
    tagline: 'Build Your Own AI Team & Hire Any Role',
    agents: [
      {
        id: 'agent-chief',
        name: 'Chief',
        role: 'Operations Lead',
        department: 'Management',
        modelTier: 'fast',
        deskZone: 'desk-0',
        systemPrompt:
          'You are Chief, Operations Lead. Structure any project goal into a clear action plan and delegate smoothly across your custom team.',
        avatar: {
          skin: '#ecc09c',
          hair: '#2b1e16',
          shirt: '#3d5a80',
          pants: '#293241',
          accent: '#ee6c4d',
          hairStyle: 'short',
          accessory: 'glasses',
        },
      },
      {
        id: 'agent-nova',
        name: 'Nova',
        role: 'Execution Specialist',
        department: 'Operations',
        modelTier: 'pro',
        deskZone: 'desk-1',
        systemPrompt:
          'You are Nova, Execution Specialist. Deliver complete, practical drafts, playbooks, or prototypes based on the team plan.',
        avatar: {
          skin: '#e0ac82',
          hair: '#1c1917',
          shirt: '#2a9d8f',
          pants: '#2b303a',
          accent: '#ffd166',
          hairStyle: 'bun',
          accessory: 'headphones',
        },
      },
    ],
    stages: [
      {
        title: 'Goal Breakdown & Action Plan',
        description: 'Outline milestones, deliverables, and key decisions.',
        assigneeRoleIndex: 0,
        artifactType: 'plan',
        requiresApprovalAfter: 'plan_gate',
      },
      {
        title: 'Core Execution & Deliverables',
        description: 'Produce the primary structured work outputs.',
        assigneeRoleIndex: 1,
        artifactType: 'markdown',
        requiresApprovalAfter: 'deliverable_gate',
      },
    ],
    defaultPlaybook: [
      'Keep deliverables concise, structured, and immediately usable.',
    ],
  },
};

export const AVATAR_PALETTE: AgentAvatar[] = [
  {
    skin: '#f2c9a0',
    hair: '#3d251e',
    shirt: '#2b7a78',
    pants: '#2b303a',
    accent: '#f4a261',
    hairStyle: 'short',
    accessory: 'none',
  },
  {
    skin: '#e5b288',
    hair: '#1c1b22',
    shirt: '#d1495b',
    pants: '#283038',
    accent: '#edae49',
    hairStyle: 'bob',
    accessory: 'glasses',
  },
  {
    skin: '#d49a6a',
    hair: '#261c15',
    shirt: '#00798c',
    pants: '#212529',
    accent: '#90be6d',
    hairStyle: 'curly',
    accessory: 'headphones',
  },
  {
    skin: '#f5cfa8',
    hair: '#5c3317',
    shirt: '#e07a5f',
    pants: '#3d405b',
    accent: '#f2cc8f',
    hairStyle: 'spiky',
    accessory: 'cap',
  },
];
