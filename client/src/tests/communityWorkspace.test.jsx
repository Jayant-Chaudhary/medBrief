import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import CommunityWorkspace from '../pages/community/CommunityWorkspace.jsx';

vi.mock('../services/apiClient', () => ({ request: vi.fn() }));

describe('CommunityWorkspace', () => {
  it('renders the workspace shell and skeleton before the first load resolves', () => {
    const html = renderToStaticMarkup(<CommunityWorkspace />);
    expect(html).toContain('Community care workspace');
    expect(html).toContain('Private community review and outreach');
    expect(html).toContain('Loading community workspace');
    expect(html).toContain('animate-pulse');
  });
});
