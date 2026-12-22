import crypto from 'node:crypto';
import type {
  AuthUser,
  BloodGroup,
  DonationRecord,
  DonorCheckpoint,
  DonorProfile,
  ReferralRecord,
  UserRole,
} from '../types.js';

interface StoredAccount extends AuthUser {
  passwordHash: string;
}

interface StoredDonorData {
  donations: DonationRecord[];
  referrals: ReferralRecord[];
}

function hashPassword(password: string, salt?: string): string {
  const actualSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 32).toString('hex');
  return `${actualSalt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  const candidate = crypto.scryptSync(password, salt, 32);
  const original = Buffer.from(keyHex, 'hex');
  if (candidate.length !== original.length) return false;
  return crypto.timingSafeEqual(candidate, original);
}

/**
 * In-memory authentication & session store with separate Patient/Family and
 * Hospital Staff accounts. Passwords are salted and hashed with scrypt.
 */
export class AuthService {
  private readonly accountsByEmail = new Map<string, StoredAccount>();
  private readonly sessions = new Map<string, string>(); // token -> email
  private readonly donorDataByUserId = new Map<string, StoredDonorData>();

  constructor(facilities: Array<{ id: string; name: string }>) {
    this.seedDefaults(facilities);
  }

  private seedDefaults(facilities: Array<{ id: string; name: string }>): void {
    const now = new Date().toISOString();

    this.createAccountInternal({
      id: 'usr-patient-1',
      name: 'Rohan Raikar (Family)',
      email: 'patient@lifeline.ai',
      phone: '+91-98450-00108',
      role: 'patient',
      password: 'password123',
      createdAt: now,
    });

    const demoDonor = this.createAccountInternal({
      id: 'usr-donor-1',
      name: 'Yashaswini K S (Donor)',
      email: 'donor@lifeline.ai',
      phone: '+91-98450-77889',
      role: 'donor',
      bloodGroup: 'O+',
      referralCode: 'LL-YASH01',
      password: 'password123',
      createdAt: now,
    });
    this.donorDataByUserId.set(demoDonor.id, {
      donations: [
        {
          id: 'don-seed-1',
          facilityId: 'fac-13',
          facilityName: 'Lions Blood Bank Yelahanka',
          area: 'Yelahanka',
          bloodGroup: 'O+',
          units: 1,
          pointsEarned: 100,
          timestamp: new Date(Date.now() - 86400000 * 30).toISOString(),
        },
      ],
      referrals: [
        {
          id: 'ref-seed-1',
          friendName: 'Mohit Gurav',
          friendContact: '+91-98450-22334',
          pointsEarned: 50,
          timestamp: new Date(Date.now() - 86400000 * 14).toISOString(),
        },
      ],
    });

    const hospitalSeeds = [
      { id: 'fac-01', email: 'aster@hospital.ai', name: 'Aster CMI Duty Desk', phone: '+91-80-4342-0100' },
      { id: 'fac-02', email: 'cytecare@hospital.ai', name: 'Cytecare Admission Desk', phone: '+91-80-2217-6767' },
      { id: 'fac-04', email: 'manipal@hospital.ai', name: 'Manipal Hebbal ICU Desk', phone: '+91-80-6165-6666' },
      { id: 'fac-13', email: 'lions@bloodbank.ai', name: 'Lions Blood Bank Desk', phone: '+91-80-2856-2424' },
      { id: 'fac-30', email: 'sai@bloodbank.ai', name: 'Sai Blood Bank Desk', phone: '+91-7019814745' },
      { id: 'fac-31', email: 'raikar@bloodbank.ai', name: 'Raikar Banks of Blood Desk', phone: '+91-9110880702' },
    ];

    for (const hs of hospitalSeeds) {
      const facility = facilities.find((f) => f.id === hs.id);
      if (!facility) continue;
      this.createAccountInternal({
        id: `usr-hosp-${hs.id}`,
        name: hs.name,
        email: hs.email,
        phone: hs.phone,
        role: 'hospital',
        facilityId: facility.id,
        facilityName: facility.name,
        password: 'password123',
        createdAt: now,
      });
    }
  }

  private createAccountInternal(input: AuthUser & { password: string }): StoredAccount {
    const email = input.email.trim().toLowerCase();
    const record: StoredAccount = {
      id: input.id,
      name: input.name.trim(),
      email,
      phone: input.phone.trim(),
      role: input.role,
      facilityId: input.facilityId,
      facilityName: input.facilityName,
      bloodGroup: input.bloodGroup,
      referralCode: input.referralCode,
      createdAt: input.createdAt,
      passwordHash: hashPassword(input.password),
    };
    this.accountsByEmail.set(email, record);
    return record;
  }

  register(input: {
    name: string;
    email: string;
    phone?: string;
    password: string;
    role: UserRole;
    facilityId?: string;
    facilityName?: string;
    bloodGroup?: BloodGroup;
    referredByCode?: string;
  }): { token: string; user: AuthUser } {
    const email = input.email.trim().toLowerCase();
    if (!email || !email.includes('@')) {
      throw new Error('Please enter a valid email address');
    }
    if (!input.name?.trim()) {
      throw new Error('Name is required');
    }
    if (!input.password || input.password.length < 6) {
      throw new Error('Password must be at least 6 characters');
    }
    if (this.accountsByEmail.has(email)) {
      throw new Error('An account with this email already exists');
    }
    if (input.role === 'hospital' && !input.facilityId) {
      throw new Error('Hospital staff accounts must be linked to a facility');
    }

    const referralCode =
      input.role === 'donor'
        ? `LL-${input.name
            .replace(/[^A-Za-z]/g, '')
            .slice(0, 4)
            .toUpperCase()
            .padEnd(4, 'X')}${crypto.randomBytes(1).toString('hex').toUpperCase()}`
        : undefined;

    const account = this.createAccountInternal({
      id: `usr-${crypto.randomBytes(4).toString('hex')}`,
      name: input.name,
      email,
      phone: input.phone?.trim() || '+91-90000-00000',
      role: input.role,
      facilityId: input.role === 'hospital' ? input.facilityId : undefined,
      facilityName: input.role === 'hospital' ? input.facilityName : undefined,
      bloodGroup: input.role === 'donor' ? input.bloodGroup ?? 'O+' : undefined,
      referralCode,
      password: input.password,
      createdAt: new Date().toISOString(),
    });

    if (account.role === 'donor') {
      this.donorDataByUserId.set(account.id, { donations: [], referrals: [] });

      // Credit the referring donor if a valid referral code was supplied
      const code = input.referredByCode?.trim().toUpperCase();
      if (code) {
        for (const existing of this.accountsByEmail.values()) {
          if (existing.role === 'donor' && existing.referralCode === code) {
            this.recordReferral(existing.id, account.name, account.email);
            break;
          }
        }
      }
    }

    const token = crypto.randomBytes(24).toString('hex');
    this.sessions.set(token, account.email);
    return { token, user: this.sanitize(account) };
  }

  getDonorProfile(userId: string): DonorProfile | undefined {
    const account = Array.from(this.accountsByEmail.values()).find(
      (a) => a.id === userId && a.role === 'donor',
    );
    if (!account) return undefined;

    const data = this.donorDataByUserId.get(userId) ?? { donations: [], referrals: [] };
    const donationsCount = data.donations.length;
    const totalUnitsDonated = data.donations.reduce((s, d) => s + d.units, 0);
    const referralsCount = data.referrals.length;
    const rewardPoints =
      data.donations.reduce((s, d) => s + d.pointsEarned, 0) +
      data.referrals.reduce((s, r) => s + r.pointsEarned, 0);

    const tier: DonorProfile['tier'] =
      rewardPoints >= 1000
        ? 'Platinum'
        : rewardPoints >= 600
          ? 'Gold'
          : rewardPoints >= 300
            ? 'Silver'
            : rewardPoints >= 100
              ? 'Bronze'
              : 'Starter';

    const checkpoints: DonorCheckpoint[] = [
      {
        id: 'cp-first',
        title: 'First Drop',
        description: 'Complete your first voluntary blood donation.',
        target: 1,
        current: donationsCount,
        metric: 'donations',
        reward: 'Bronze Donor Badge + Free Health Checkup',
        unlocked: donationsCount >= 1,
      },
      {
        id: 'cp-three',
        title: 'Lifesaver ×3',
        description: 'Donate 3 times (up to 9 lives impacted).',
        target: 3,
        current: donationsCount,
        metric: 'donations',
        reward: 'Silver Badge + Priority Family Credit',
        unlocked: donationsCount >= 3,
      },
      {
        id: 'cp-ref-3',
        title: 'Community Advocate',
        description: 'Refer 3 friends or classmates to donate.',
        target: 3,
        current: referralsCount,
        metric: 'referrals',
        reward: 'Referral Champion Certificate (+150 pts)',
        unlocked: referralsCount >= 3,
      },
      {
        id: 'cp-hero',
        title: 'LifeLine Hero',
        description: 'Reach 500 total reward points from donations & referrals.',
        target: 500,
        current: rewardPoints,
        metric: 'points',
        reward: 'Gold Donor Badge + Partner Hospital Voucher',
        unlocked: rewardPoints >= 500,
      },
    ];

    return {
      userId: account.id,
      name: account.name,
      email: account.email,
      bloodGroup: account.bloodGroup ?? 'O+',
      referralCode: account.referralCode ?? 'LL-DONOR',
      donationsCount,
      totalUnitsDonated,
      referralsCount,
      rewardPoints,
      tier,
      livesImpacted: totalUnitsDonated * 3,
      checkpoints,
      donations: [...data.donations],
      referrals: [...data.referrals],
    };
  }

  recordDonation(
    userId: string,
    record: Omit<DonationRecord, 'id' | 'pointsEarned' | 'timestamp'>,
  ): DonorProfile | undefined {
    const data = this.donorDataByUserId.get(userId);
    if (!data) return undefined;
    data.donations.unshift({
      ...record,
      id: `don-${crypto.randomBytes(3).toString('hex')}`,
      pointsEarned: record.units * 100,
      timestamp: new Date().toISOString(),
    });
    return this.getDonorProfile(userId);
  }

  recordReferral(
    userId: string,
    friendName: string,
    friendContact: string,
  ): DonorProfile | undefined {
    const data = this.donorDataByUserId.get(userId);
    if (!data) return undefined;
    data.referrals.unshift({
      id: `ref-${crypto.randomBytes(3).toString('hex')}`,
      friendName: friendName.trim(),
      friendContact: friendContact.trim(),
      pointsEarned: 50,
      timestamp: new Date().toISOString(),
    });
    return this.getDonorProfile(userId);
  }

  login(input: {
    email: string;
    password: string;
    expectedRole?: UserRole;
  }): { token: string; user: AuthUser } {
    const email = input.email.trim().toLowerCase();
    const account = this.accountsByEmail.get(email);
    if (!account || !verifyPassword(input.password, account.passwordHash)) {
      throw new Error('Invalid email or password');
    }
    if (input.expectedRole && account.role !== input.expectedRole) {
      throw new Error(
        `This account is registered for ${account.role} login — switch to the ${account.role} tab.`,
      );
    }

    const token = crypto.randomBytes(24).toString('hex');
    this.sessions.set(token, account.email);
    return { token, user: this.sanitize(account) };
  }

  getUserFromToken(token?: string): AuthUser | undefined {
    if (!token) return undefined;
    const email = this.sessions.get(token);
    if (!email) return undefined;
    const account = this.accountsByEmail.get(email);
    return account ? this.sanitize(account) : undefined;
  }

  logout(token?: string): void {
    if (token) {
      this.sessions.delete(token);
    }
  }

  private sanitize(account: StoredAccount): AuthUser {
    const { passwordHash: _ignored, ...safe } = account;
    return safe;
  }
}
