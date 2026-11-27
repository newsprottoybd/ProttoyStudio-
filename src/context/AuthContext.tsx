import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import type { User } from '../types.ts';
import { apiRequest, setSessionToken, clearSessionToken, getSessionToken } from '../services/api.ts';
import { useToast } from './ToastContext.tsx';

interface AuthContextType {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<{ success: boolean; message?: string; error?: string; pendingApproval?: boolean }>;
  register: (name: string, email: string, password: string, phone?: string, adminKey?: string) => Promise<{ success: boolean; message?: string; pendingApproval?: boolean }>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  updateProfile: (name: string, email: string, phone?: string) => Promise<boolean>;
  updateAvatar: (avatarUrl: string) => Promise<boolean>;
  checkApprovalStatus: (email: string) => Promise<{ status: string; role?: string }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const { showToast } = useToast();

  const refreshUser = useCallback(async () => {
    try {
      const res = await apiRequest<{ authenticated: boolean; user: User | null }>('/api/auth/me');
      if (res.ok && res.data && res.data.authenticated && res.data.user) {
        setUser(res.data.user);
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const login = async (email: string, password: string) => {
    try {
      const res = await apiRequest<{ success: boolean; token?: string; user?: User; message?: string; error?: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password })
      });

      if (res.ok && res.data && res.data.success && res.data.token) {
        setSessionToken(res.data.token);
        if (res.data.user) {
          setUser(res.data.user);
        } else {
          await refreshUser();
        }
        showToast('লগইন সফল হয়েছে!');
        return { success: true };
      }

      if (res.data?.error === 'PENDING_APPROVAL') {
        return {
          success: false,
          pendingApproval: true,
          message: res.data.message || 'আপনার অ্যাকাউন্টটি অনুমোদনের অপেক্ষায় রয়েছে।'
        };
      }

      return {
        success: false,
        error: res.data?.message || res.error || 'ভুল ইমেইল বা পাসওয়ার্ড!'
      };
    } catch (err: any) {
      return {
        success: false,
        error: err.message || 'লগইন অনুরোধ ব্যর্থ হয়েছে।'
      };
    }
  };

  const register = async (name: string, email: string, password: string, phone?: string, adminKey?: string) => {
    try {
      const res = await apiRequest<{ success: boolean; token?: string; user?: User; message?: string; pendingApproval?: boolean }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ name, email, password, phone, adminKey, secretKey: adminKey })
      });

      if (res.ok && res.data && res.data.success) {
        if (res.data.token) {
          setSessionToken(res.data.token);
          if (res.data.user) setUser(res.data.user);
        }
        if (!res.data.pendingApproval) {
          showToast('সিক্রেট কী যাচাই সম্পন্ন! অ্যাকাউন্ট সরাসরি অনুমোদিত হয়েছে।');
        }
        return {
          success: true,
          pendingApproval: Boolean(res.data.pendingApproval),
          message: res.data.message
        };
      }

      return {
        success: false,
        message: res.data?.message || res.error || 'নিবন্ধন সম্পন্ন করা যায়নি।'
      };
    } catch (err: any) {
      return {
        success: false,
        message: err.message || 'নিবন্ধন অনুরোধ ব্যর্থ হয়েছে।'
      };
    }
  };

  const logout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {}
    clearSessionToken();
    setUser(null);
    showToast('লগআউট সম্পন্ন হয়েছে।');
  };

  const updateProfile = async (name: string, email: string, phone?: string): Promise<boolean> => {
    try {
      const res = await apiRequest<{ success: boolean; user?: User; message?: string }>('/api/auth/profile', {
        method: 'POST',
        body: JSON.stringify({ name, email, phone })
      });

      if (res.ok && res.data && res.data.success) {
        if (res.data.user) setUser(res.data.user);
        showToast(res.data.message || 'প্রোফাইল সফলভাবে সংরক্ষিত হয়েছে!');
        return true;
      }
      showToast(res.data?.message || 'প্রোফাইল আপডেট ব্যর্থ হয়েছে।', true);
      return false;
    } catch (err: any) {
      showToast(err.message || 'প্রোফাইল সংরক্ষণে সমস্যা হয়েছে।', true);
      return false;
    }
  };

  const updateAvatar = async (avatarUrl: string): Promise<boolean> => {
    try {
      const res = await apiRequest<{ success: boolean; user?: User; message?: string }>('/api/auth/profile-picture', {
        method: 'POST',
        body: JSON.stringify({ avatarUrl })
      });

      if (res.ok && res.data && res.data.success) {
        if (res.data.user) setUser(res.data.user);
        showToast('প্রোফাইল ছবি সফলভাবে আপডেট হয়েছে!');
        return true;
      }
      showToast(res.data?.message || 'ছবি সংরক্ষণ ব্যর্থ হয়েছে।', true);
      return false;
    } catch (err: any) {
      showToast(err.message || 'ছবি আপলোড করতে সমস্যা হয়েছে।', true);
      return false;
    }
  };

  const checkApprovalStatus = async (email: string) => {
    try {
      const res = await apiRequest<{ status: string; role?: string }>(`/api/auth/status?email=${encodeURIComponent(email)}`);
      if (res.ok && res.data) {
        return res.data;
      }
      return { status: 'unknown' };
    } catch {
      return { status: 'unknown' };
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        register,
        logout,
        refreshUser,
        updateProfile,
        updateAvatar,
        checkApprovalStatus
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
