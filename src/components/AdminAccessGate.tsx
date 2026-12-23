import { LogIn, LogOut, Shield, ShieldAlert } from 'lucide-react';
import type { User } from 'firebase/auth';

interface AdminAccessGateProps {
  user: User | null;
  checking: boolean;
  isAdmin: boolean;
  authError: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onBackToApp: () => void;
}

export function AdminAccessGate({
  user,
  checking,
  isAdmin,
  authError,
  onSignIn,
  onSignOut,
  onBackToApp,
}: AdminAccessGateProps) {
  if (checking) {
    return (
      <div className="bg-white rounded-[28px] border border-[#DFE6E2] p-6 text-center space-y-2">
        <div className="w-10 h-10 rounded-full bg-[#E6F4EE] text-[#008751] flex items-center justify-center mx-auto">
          <Shield className="w-5 h-5" />
        </div>
        <p className="text-sm font-semibold text-[#111815]">Verifying admin access...</p>
        <p className="text-xs text-[#6B7872]">Checking your signed-in Google account.</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="bg-white rounded-[28px] border border-[#DFE6E2] p-6 space-y-4">
        <div className="w-11 h-11 rounded-full bg-[#E6F4EE] text-[#008751] flex items-center justify-center">
          <Shield className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-[#111815]">Trip Buddy Admin</h2>
          <p className="text-xs text-[#4A5550] mt-1 leading-relaxed">
            Sign in with your authorized admin Google account to manage stops, review and approve field submissions, and export datasets.
          </p>
        </div>

        {authError && (
          <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-2xl px-3.5 py-2">
            {authError}
          </p>
        )}

        <button
          type="button"
          onClick={onSignIn}
          className="w-full h-11 rounded-full bg-[#008751] hover:bg-[#006B40] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
        >
          <LogIn className="w-4 h-4" />
          Sign in with Google
        </button>

        <button
          type="button"
          onClick={onBackToApp}
          className="w-full h-9 rounded-full border border-[#DFE6E2] bg-white hover:bg-[#F4F6F5] text-xs font-medium text-[#4A5550] cursor-pointer transition-colors"
        >
          Back to Trip Buddy
        </button>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="bg-white rounded-[28px] border border-red-200 p-6 space-y-4">
        <div className="w-11 h-11 rounded-full bg-red-50 text-red-700 flex items-center justify-center">
          <ShieldAlert className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-[#111815]">Admin access required</h2>
          <p className="text-xs text-[#4A5550] mt-1 leading-relaxed">
            You are signed in as <strong>{user.email || user.displayName}</strong>, which does not have admin permission on Trip Buddy.
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={onSignOut}
            className="w-full h-10 rounded-full bg-[#008751] hover:bg-[#006B40] text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out &amp; switch account
          </button>
          <button
            type="button"
            onClick={onBackToApp}
            className="w-full h-9 rounded-full border border-[#DFE6E2] bg-white hover:bg-[#F4F6F5] text-xs font-medium text-[#4A5550] cursor-pointer transition-colors"
          >
            Back to Trip Buddy
          </button>
        </div>
      </div>
    );
  }

  return null;
}
