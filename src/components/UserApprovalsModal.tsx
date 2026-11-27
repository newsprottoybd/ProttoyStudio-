import React, { useState, useEffect } from 'react';
import type { User } from '../types.ts';
import { apiRequest } from '../services/api.ts';
import { useToast } from '../context/ToastContext.tsx';

interface UserApprovalsModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: User | null;
  onUsersUpdated?: () => void;
}

export const UserApprovalsModal: React.FC<UserApprovalsModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onUsersUpdated
}) => {
  const { showToast } = useToast();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);

  const loadUsers = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ success: boolean; users: User[] }>('/api/admin/users');
      if (res.ok && res.data && Array.isArray(res.data.users)) {
        setUsers(res.data.users);
      } else {
        showToast('ব্যবহারকারী তালিকা লোড ব্যর্থ হয়েছে', true);
      }
    } catch {
      showToast('সার্ভার সংযোগে ত্রুটি', true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadUsers();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleUpdateStatusAndRole = async (userId: string, status: string, role: string) => {
    setProcessingId(userId);
    try {
      const res = await apiRequest<{ success: boolean; message?: string }>(`/api/admin/users/${userId}/status`, {
        method: 'POST',
        body: JSON.stringify({ status, role })
      });

      if (res.ok && res.data && res.data.success) {
        showToast(res.data.message || 'স্ট্যাটাস আপডেট সম্পন্ন হয়েছে');
        await loadUsers();
        onUsersUpdated?.();
      } else {
        showToast(res.data?.message || res.error || 'আপডেট করা যায়নি', true);
      }
    } catch (err: any) {
      showToast(err.message || 'আপডেট ব্যর্থ হয়েছে', true);
    } finally {
      setProcessingId(null);
    }
  };

  const handleDeleteUser = async (userId: string, userName: string) => {
    if (!window.confirm(`আপনি কি নিশ্চিতভাবে "${userName}" এর অ্যাকাউন্ট স্থায়ীভাবে মুছে ফেলতে চান?`)) {
      return;
    }

    setProcessingId(userId);
    try {
      const res = await apiRequest(`/api/admin/users/${userId}`, { method: 'DELETE' });
      if (res.ok) {
        showToast('অ্যাকাউন্ট সফলভাবে মুছে ফেলা হয়েছে');
        await loadUsers();
        onUsersUpdated?.();
      } else {
        showToast(res.data?.message || res.error || 'ডিলিট করা যায়নি', true);
      }
    } catch (err: any) {
      showToast(err.message || 'ডিলিট ব্যর্থ হয়েছে', true);
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box" style={{ maxWidth: '680px' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-box-header">
          <h3>
            <i className="fa-solid fa-users-gear" style={{ color: '#2aacc8' }}></i>
            <span>অ্যাডমিন ও মডারেটর অনুমোদন তালিকা</span>
          </h3>
          <button
            type="button"
            className="drawer-close-btn"
            onClick={onClose}
            title="বন্ধ করুন"
            aria-label="Close"
          >
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        <div className="modal-box-body">
          <div
            style={{
              fontSize: '12px',
              color: '#7f91a4',
              marginBottom: '14px',
              background: 'rgba(42,172,200,0.06)',
              padding: '10px',
              borderRadius: '8px',
              border: '1px solid rgba(42,172,200,0.2)'
            }}
          >
            <i className="fa-solid fa-shield-halved" style={{ color: '#2aacc8' }}></i>{' '}
            <strong>অনুমোদন নির্দেশিকা:</strong>
            <ul style={{ margin: '6px 0 0 18px', lineHeight: 1.6 }}>
              <li><strong>অ্যাডমিন (Admin):</strong> যেকোনো নিউজ প্রকাশ, সম্পাদনা এবং ডিলিট করতে পারবেন।</li>
              <li><strong>মডারেটর (Moderator):</strong> শুধুমাত্র নিজের তৈরিকৃত নিউজ লিখতে ও সম্পাদনা করতে পারবেন।</li>
            </ul>
          </div>

          {loading ? (
            <div style={{ textAlign: 'center', color: '#7f91a4', padding: '24px' }}>
              <i className="fa-solid fa-spinner fa-spin" style={{ fontSize: '20px', color: '#2aacc8' }}></i>
              <p style={{ marginTop: '8px', fontSize: '12px' }}>ব্যবহারকারী তালিকা লোড হচ্ছে...</p>
            </div>
          ) : users.length === 0 ? (
            <div style={{ textAlign: 'center', color: '#7f91a4', padding: '24px' }}>
              কোনো নিবন্ধিত ব্যবহারকারী পাওয়া যায়নি।
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {[...users].sort((a, b) => {
                if (a.status === 'pending' && b.status !== 'pending') return -1;
                if (a.status !== 'pending' && b.status === 'pending') return 1;
                return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
              }).map((u) => {
                const isApproved = u.status === 'approved';
                const isPending = u.status === 'pending';
                const isRejected = u.status === 'rejected' || u.status === 'suspended';

                const statusClass = isApproved ? 'approved' : (isPending ? 'pending' : 'rejected');
                const statusLabel = isApproved ? 'Approved' : (isPending ? 'Pending' : 'Rejected');
                const roleName = u.role === 'super_admin' ? 'Super Admin' : (u.role === 'moderator' ? 'মডারেটর' : 'অ্যাডমিন');
                const isCurrent = currentUser?.id === u.id;
                const isBusy = processingId === u.id;

                return (
                  <div key={u.id} className="user-item-row">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                      <div style={{ fontSize: '14px', fontWeight: 700, color: '#fff', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <span>{u.name}</span>
                        <span className={`user-role-tag ${u.role}`}>{roleName}</span>
                        <span className={`status-badge ${statusClass}`} style={{ fontSize: '10px', padding: '2px 7px' }}>
                          {statusLabel}
                        </span>
                        {isCurrent && (
                          <span style={{ fontSize: '10px', color: '#2aacc8', background: 'rgba(42,172,200,0.1)', padding: '1px 6px', borderRadius: '4px' }}>
                            (আপনি)
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '12px', color: '#7f91a4' }}>
                        <span>
                          <i className="fa-solid fa-envelope"></i> {u.email}
                        </span>
                        {u.phone && (
                          <span style={{ marginLeft: '8px', color: '#2aacc8' }}>
                            <i className="fa-solid fa-phone"></i> {u.phone}
                          </span>
                        )}
                        {u.approvedBy && (
                          <span style={{ marginLeft: '8px', color: '#66bb6a', fontSize: '11px' }}>
                            <i className="fa-solid fa-user-check"></i> {u.approvedBy}
                          </span>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      {isPending && (
                        <>
                          <button
                            type="button"
                            className="btn-user-action approve-admin"
                            disabled={isBusy}
                            onClick={() => handleUpdateStatusAndRole(u.id, 'approved', 'admin')}
                            title="অ্যাডমিন হিসেবে অনুমোদন"
                          >
                            <i className="fa-solid fa-user-shield"></i> অ্যাডমিন
                          </button>
                          <button
                            type="button"
                            className="btn-user-action approve-mod"
                            disabled={isBusy}
                            onClick={() => handleUpdateStatusAndRole(u.id, 'approved', 'moderator')}
                            title="মডারেটর হিসেবে অনুমোদন"
                          >
                            <i className="fa-solid fa-feather"></i> মডারেটর
                          </button>
                          <button
                            type="button"
                            className="btn-user-action reject"
                            disabled={isBusy}
                            onClick={() => handleUpdateStatusAndRole(u.id, 'rejected', u.role)}
                            title="আবেদন বাতিল করুন"
                          >
                            <i className="fa-solid fa-xmark"></i> বাতিল
                          </button>
                        </>
                      )}

                      {isApproved && u.role !== 'super_admin' && !isCurrent && (
                        <>
                          <select
                            className="role-select-mini"
                            value={u.role}
                            disabled={isBusy}
                            onChange={(e) => handleUpdateStatusAndRole(u.id, u.status, e.target.value)}
                            title="রোল পরিবর্তন"
                          >
                            <option value="admin">অ্যাডমিন</option>
                            <option value="moderator">মডারেটর</option>
                          </select>
                          <button
                            type="button"
                            className="btn-user-action reject"
                            disabled={isBusy}
                            onClick={() => handleUpdateStatusAndRole(u.id, 'rejected', u.role)}
                            title="অনুমোদন বাতিল করুন"
                          >
                            <i className="fa-solid fa-ban"></i> বাতিল
                          </button>
                        </>
                      )}

                      {isRejected && (
                        <button
                          type="button"
                          className="btn-user-action approve-mod"
                          disabled={isBusy}
                          onClick={() => handleUpdateStatusAndRole(u.id, 'approved', u.role || 'moderator')}
                          title="পুনর্বহাল ও অনুমোদন"
                        >
                          <i className="fa-solid fa-rotate-left"></i> পুনর্বহাল
                        </button>
                      )}

                      {u.role !== 'super_admin' && !isCurrent && (
                        <button
                          type="button"
                          className="btn-user-action delete"
                          disabled={isBusy}
                          onClick={() => handleDeleteUser(u.id, u.name)}
                          title="স্থায়ীভাবে মুছে ফেলুন"
                        >
                          <i className="fa-solid fa-trash"></i>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="modal-box-footer">
          <button type="button" className="btn-modal secondary" onClick={loadUsers} disabled={loading}>
            <i className={`fa-solid fa-rotate ${loading ? 'fa-spin' : ''}`}></i> তালিকা রিফ্রেশ
          </button>
          <button type="button" className="btn-modal primary" onClick={onClose}>
            সম্পন্ন
          </button>
        </div>
      </div>
    </div>
  );
};
