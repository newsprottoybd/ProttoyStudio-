import React, { useState } from 'react';
import type { Poll, User } from '../types.ts';
import { formatBanglaNumber, formatBanglaDate, apiRequest } from '../services/api.ts';
import { useToast } from '../context/ToastContext.tsx';

interface PollFeedProps {
  polls: Poll[];
  currentUser: User | null;
  loading: boolean;
  onRefreshPolls: () => void;
  onOpenCreatePoll: () => void;
}

export const PollFeed: React.FC<PollFeedProps> = ({
  polls,
  currentUser,
  loading,
  onRefreshPolls,
  onOpenCreatePoll
}) => {
  const { showToast } = useToast();
  const [selectedChoices, setSelectedChoices] = useState<Record<string, string>>({});
  const [votingPollId, setVotingPollId] = useState<string | null>(null);

  const handleVoteSubmit = async (pollId: string) => {
    const choice = selectedChoices[pollId];
    if (!choice) {
      showToast('অনুগ্রহ করে একটি অপশন বেছে নিন', true);
      return;
    }

    setVotingPollId(pollId);
    try {
      const res = await apiRequest(`/api/polls/${pollId}/vote`, {
        method: 'POST',
        body: JSON.stringify({
          optionId: choice,
          voterId: currentUser?.email || currentUser?.id || 'guest_voter_' + Date.now()
        })
      });

      if (res.ok && res.data && res.data.success) {
        localStorage.setItem(`bongoeye_voted_${pollId}`, 'true');
        showToast('আপনার ভোট সফলভাবে সংরক্ষিত হয়েছে!');
        onRefreshPolls();
      } else {
        showToast(res.data?.message || res.error || 'ভোট গ্রহণে সমস্যা হয়েছে', true);
      }
    } catch (err: any) {
      showToast(err.message || 'ভোট পাঠানো যায়নি', true);
    } finally {
      setVotingPollId(null);
    }
  };

  if (loading && polls.length === 0) {
    return (
      <div style={{ textAlign: 'center', color: '#7f91a4', padding: '40px 20px' }}>
        <i className="fa-solid fa-spinner fa-spin" style={{ fontSize: '24px', color: '#2aacc8' }}></i>
        <p style={{ marginTop: '10px', fontSize: '13px' }}>জনমত পোল লোড হচ্ছে...</p>
      </div>
    );
  }

  if (polls.length === 0) {
    return (
      <div className="empty-news-box">
        <i className="fa-solid fa-chart-simple"></i>
        <h3 style={{ color: '#fff', fontSize: '16px', marginBottom: '6px' }}>কোনো পোল পাওয়া যায়নি</h3>
        <p style={{ fontSize: '13px', marginBottom: '16px' }}>
          অ্যাডমিন প্যানেল থেকে স্বতন্ত্র পোল তৈরি করা হলে তা এখানে সরাসরি দেখা যাবে।
        </p>
        <button
          type="button"
          className="btn-edit-news"
          onClick={onOpenCreatePoll}
          style={{ padding: '10px 18px', fontSize: '13px', margin: '0 auto', display: 'inline-flex' }}
        >
          <i className="fa-solid fa-plus"></i> নতুন পোল তৈরি করুন
        </button>
      </div>
    );
  }

  const userEmail = currentUser?.email?.toLowerCase() || '';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {polls.map((poll) => {
        const hasVotedLocal = localStorage.getItem(`bongoeye_voted_${poll.id}`) === 'true';
        const hasVotedServer = Array.isArray(poll.voters) && userEmail && poll.voters.map(v => v.toLowerCase()).includes(userEmail);
        const userHasVoted = hasVotedLocal || Boolean(hasVotedServer);
        const isClosed = poll.status === 'closed';
        const showResults = userHasVoted || isClosed;
        const totalVotes = poll.totalVotes || 0;

        return (
          <div key={poll.id} className="poll-feed-card" data-poll-id={poll.id}>
            <div className="poll-feed-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span className={`privacy-badge ${isClosed ? 'private' : 'public'}`}>
                  <i className={`fa-solid ${isClosed ? 'fa-lock' : 'fa-signal'}`}></i>
                  {isClosed ? 'ভোট সমাপ্ত' : 'সক্রিয় পোল'}
                </span>
                <span className="stat-chip views">
                  <i className="fa-solid fa-users"></i>
                  <span>{formatBanglaNumber(totalVotes)} ভোট</span>
                </span>
              </div>
              <span className="stat-chip date">
                <i className="fa-regular fa-clock"></i>
                <span>{formatBanglaDate(poll.createdAt)}</span>
              </span>
            </div>

            <h3 style={{ fontSize: '16px', fontWeight: 700, color: '#fff', margin: '0 0 10px 0', lineHeight: 1.4 }}>
              {poll.question}
            </h3>

            <div style={{ marginBottom: '12px' }}>
              <span className="author-pill">
                <span className="author-avatar-tiny" style={{ background: '#2aacc8' }}>
                  <i className="fa-solid fa-chart-simple" style={{ fontSize: '9px' }}></i>
                </span>
                <span>প্রকাশক: {poll.creatorName || 'Prottoy Studio অফিসিয়াল'}</span>
              </span>
            </div>

            <div className="poll-feed-body">
              {showResults ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', margin: '14px 0' }}>
                  {poll.options.map((opt) => {
                    const votes = opt.votes || 0;
                    const pct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;
                    return (
                      <div key={opt.id} className="poll-progress-track">
                        <div className="poll-progress-fill" style={{ width: `${pct}%` }} />
                        <div className="poll-progress-text">
                          <span>{opt.text}</span>
                          <strong>
                            {pct}% ({formatBanglaNumber(votes)} ভোট)
                          </strong>
                        </div>
                      </div>
                    );
                  })}

                  {userHasVoted && (
                    <div className="voted-indicator-badge" style={{ alignSelf: 'flex-start', marginTop: '6px' }}>
                      <i className="fa-solid fa-circle-check"></i> আপনার ভোট গৃহীত হয়েছে
                    </div>
                  )}

                  {isClosed && !userHasVoted && (
                    <div style={{ fontSize: '12px', color: '#ef5350', marginTop: '10px', fontWeight: 600, textAlign: 'center' }}>
                      <i className="fa-solid fa-ban"></i> এই পোলে ভোটগ্রহণ শেষ হয়েছে
                    </div>
                  )}
                </div>
              ) : (
                <div className="poll-vote-options">
                  {poll.options.map((opt) => (
                    <label key={opt.id} className="poll-vote-label">
                      <input
                        type="radio"
                        name={`poll_choice_${poll.id}`}
                        value={opt.id}
                        checked={selectedChoices[poll.id] === opt.id}
                        onChange={() => setSelectedChoices(prev => ({ ...prev, [poll.id]: opt.id }))}
                      />
                      <span>{opt.text}</span>
                    </label>
                  ))}

                  <div style={{ marginTop: '14px', display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="btn-submit-vote"
                      onClick={() => handleVoteSubmit(poll.id)}
                      disabled={votingPollId === poll.id}
                    >
                      <i className={`fa-solid ${votingPollId === poll.id ? 'fa-spinner fa-spin' : 'fa-check-to-slot'}`}></i>
                      <span>{votingPollId === poll.id ? 'ভোট পাঠানো হচ্ছে...' : 'ভোট দিন'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
