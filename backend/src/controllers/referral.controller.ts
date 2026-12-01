import { Response } from 'express';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import { generateUniqueReferralCode } from './auth/auth.utils';

/**
 * GET /api/referrals/me
 * Student referral dashboard summary and referral history.
 */
export const getMyReferralDashboard = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    const tenantId = req.user?.tenantId;

    if (!userId || !tenantId) {
      res.status(403).json({
        success: false,
        message: 'A valid student tenant session is required.',
      });
      return;
    }

    const studentProfile = await prisma.studentProfile.findUnique({
      where: { userId },
      select: {
        id: true,
        referralCode: true,
      },
    });

    if (!studentProfile) {
      res.status(404).json({
        success: false,
        message: 'Student profile not found.',
      });
      return;
    }

    // Auto-generate and persist a unique referral code for legacy students created before the referral system
    let referralCode = studentProfile.referralCode;
    if (!referralCode) {
      referralCode = await generateUniqueReferralCode();
      await prisma.studentProfile.update({
        where: { id: studentProfile.id },
        data: { referralCode },
      });
    }

    const settings = await prisma.referralSettings.findUnique({
      where: { tenantId },
    });

    const referralProgramEnabled =
      settings?.referralProgramEnabled ?? true;

    const rewardThreshold = settings?.rewardThreshold ?? 10;

    const [verifiedCount, pendingCount, referrals, offers] =
      await Promise.all([
        prisma.studentReferral.count({
          where: {
            tenantId,
            referrerStudentId: studentProfile.id,
            status: 'VERIFIED',
          },
        }),

        prisma.studentReferral.count({
          where: {
            tenantId,
            referrerStudentId: studentProfile.id,
            status: 'PENDING',
          },
        }),

        prisma.studentReferral.findMany({
          where: {
            tenantId,
            referrerStudentId: studentProfile.id,
          },
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            referralCode: true,
            status: true,
            verifiedAt: true,
            createdAt: true,
            referred: {
              select: {
                user: {
                  select: {
                    firstName: true,
                                    lastName: true,
                    emailVerified: true,
                  },
                },
              },
            },
          },
        }),

        prisma.referralOfferAssignment.findMany({
          where: {
            tenantId,
            studentProfileId: studentProfile.id,
          },
          orderBy: { assignedAt: 'desc' },
          include: {
            offer: true,
          },
        }),
      ]);

    const progress =
      rewardThreshold > 0
        ? Math.min(verifiedCount, rewardThreshold)
        : 0;

    res.status(200).json({
      success: true,
      data: {
        referralProgramEnabled,
        referralCode,
        rewardThreshold,
        verifiedCount,
        pendingCount,
        remainingToReward: Math.max(0, rewardThreshold - verifiedCount),
        progressPercentage:
          rewardThreshold > 0
            ? Math.min(100, Math.round((verifiedCount / rewardThreshold) * 100))
            : 0,
        progress,
        referrals,
        offers,
      },
    });
  } catch (error) {
    console.error('Get student referral dashboard error:', error);

    res.status(500).json({
      success: false,
      message: 'Failed to load referral dashboard.',
    });
  }
};

/**
 * GET /api/referrals/admin/analytics
 * Tenant Admin referral analytics dashboard.
 */
export const getAdminReferralAnalytics = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const tenantId = req.user?.tenantId;

    if (!tenantId) {
      res.status(403).json({
        success: false,
        message: 'A valid tenant session is required.',
      });
      return;
    }

    const search = String(req.query.search || '').trim();
    const status = String(req.query.status || '').trim().toUpperCase();

    const validStatuses = ['PENDING', 'VERIFIED', 'REJECTED'];

    const statusFilter = validStatuses.includes(status)
      ? status
      : undefined;

    const referralWhere: any = {
      tenantId,
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(search
        ? {
            OR: [
              { referralCode: { contains: search, mode: 'insensitive' } },
              {
                referrer: {
                  user: {
                    firstName: { contains: search, mode: 'insensitive' },
                  },
                },
              },
              {
                referrer: {
                  user: {
                    lastName: { contains: search, mode: 'insensitive' },
                  },
                },
              },
              {
                referred: {
                  user: {
                    firstName: { contains: search, mode: 'insensitive' },
                  },
                },
              },
              {
                referred: {
                  user: {
                    lastName: { contains: search, mode: 'insensitive' },
                  },
                },
              },
              {
                referred: {
                  user: {
                    email: { contains: search, mode: 'insensitive' },
                  },
                },
              },
            ],
          }
        : {}),
    };

    const [
      totalReferrals,
      pendingCount,
      verifiedCount,
      rejectedCount,
      referralRecords,
      leaderboardGroups,
      settings,
    ] = await Promise.all([
      prisma.studentReferral.count({
        where: { tenantId },
      }),

      prisma.studentReferral.count({
        where: { tenantId, status: 'PENDING' },
      }),

      prisma.studentReferral.count({
        where: { tenantId, status: 'VERIFIED' },
      }),

      prisma.studentReferral.count({
        where: { tenantId, status: 'REJECTED' },
      }),

      prisma.studentReferral.findMany({
        where: referralWhere,
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
          id: true,
          referralCode: true,
          status: true,
          createdAt: true,
          verifiedAt: true,
          referrer: {
            select: {
              id: true,
              referralCode: true,
              user: {
                select: {
                  firstName: true,
                  lastName: true,
                                  email: true,
                },
              },
            },
          },
          referred: {
            select: {
              id: true,
              user: {
                select: {
                  firstName: true,
                  lastName: true,
                  email: true,
                  emailVerified: true,
                },
              },
            },
          },
        },
      }),

      prisma.studentReferral.groupBy({
        by: ['referrerStudentId'],
        where: { tenantId, status: 'VERIFIED' },
        _count: {
          referrerStudentId: true,
        },
        orderBy: {
          _count: {
            referrerStudentId: 'desc',
          },
        },
        take: 10,
      }),

      prisma.referralSettings.findUnique({
        where: { tenantId },
      }),
    ]);

    const leaderboardStudentIds = leaderboardGroups.map(
      (item) => item.referrerStudentId
    );

    const leaderboardProfiles = leaderboardStudentIds.length
      ? await prisma.studentProfile.findMany({
          where: {
              id: { in: leaderboardStudentIds },
              user: { tenantId },
          },
          select: {
            id: true,
            referralCode: true,
            user: {
              select: {
                firstName: true,
                lastName: true,
                email: true,
              },
            },
          },
        })
      : [];

    const profileMap = new Map(
      leaderboardProfiles.map((profile) => [profile.id, profile])
    );

    const leaderboard = leaderboardGroups.map((item) => ({
      student: profileMap.get(item.referrerStudentId) ?? null,
      verifiedReferrals: item._count.referrerStudentId,
    }));

    res.status(200).json({
      success: true,
      data: {
        analytics: {
          totalReferrals,
          pendingCount,
          verifiedCount,
          rejectedCount,
          rewardThreshold: settings?.rewardThreshold ?? 10,
          referralProgramEnabled:
            settings?.referralProgramEnabled ?? true,
        },
        leaderboard,
        referrals: referralRecords,
      },
    });
  } catch (error) {
    console.error('Get admin referral analytics error:', error);

    res.status(500).json({
      success: false,
      message: 'Failed to load admin referral analytics.',
    });
  }
};