import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../../config/prisma';
import { Role } from '@prisma/client';
import {
  isValidEmail,
  sanitizeUser,
  validateTenantStatus,
  generateUniqueStudentId,
  createEmailVerificationToken,
  buildEmailVerificationUrl,
  generateUniqueReferralCode,
  validatePassword,
} from './auth.utils';
import { sendEmailVerificationLink } from '../../services/email.service';

export const registerStudent = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      firstName,
      lastName,
      email,
      password,
      phoneNumber,
      gradeLevel,
      section,
      gender,
      medium,
      district,
      city,
      studentIdNo,
      tenantId,
      referralCode,
    } = req.body;

    if (!email || !password || !firstName || typeof firstName !== 'string' || !firstName.trim()) {
      res.status(400).json({ success: false, message: 'Missing required student registration fields' });
      return;
    }
    const passwordError = validatePassword(password);
    if (passwordError) {
      res.status(400).json({ success: false, code: 'INVALID_PASSWORD', message: passwordError });
      return;
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    if (!isValidEmail(normalizedEmail)) {
      res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
      return;
    }

    const existingUser = await prisma.user.findFirst({
      where: { email: { equals: normalizedEmail, mode: 'insensitive' } },
    });
    if (existingUser) {
      res.status(409).json({
        success: false,
        requiresEmailVerification: !existingUser.emailVerified,
        message: existingUser.emailVerified
          ? 'Email already registered.'
          : 'This email is already registered and awaiting verification. Please check your email or resend the verification link.',
      });
      return;
    }

 // Resolve tenant from referral code first
let selectedTenantId = tenantId;

if (typeof referralCode === 'string' && referralCode.trim()) {
  const referralOwner = await prisma.studentProfile.findUnique({
    where: { referralCode: referralCode.trim() },
    include: {
      user: {
        select: {
          tenantId: true,
        },
      },
    },
  });

  if (referralOwner?.user?.tenantId) {
    selectedTenantId = referralOwner.user.tenantId;
  }
}

// Default to first active tenant if none specified
if (!selectedTenantId) {
  const defaultTenant = await prisma.tenant.findFirst({
    where: {
      deletedAt: null,
      status: { notIn: ['SUSPENDED', 'INACTIVE'] },
    },
  });

  selectedTenantId = defaultTenant?.id;
}

    if (!selectedTenantId) {
      res.status(400).json({ success: false, message: 'No valid tenant found to register student' });
      return;
    }

    const tenantCheck = await validateTenantStatus(selectedTenantId);
    if (!tenantCheck.valid) {
      res.status(403).json({
        success: false,
        message: tenantCheck.message || 'Registration is unavailable for this organization.',
      });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 12);

    let generatedStudentIdNo = typeof studentIdNo === 'string' && studentIdNo.trim()
      ? studentIdNo.trim()
      : await generateUniqueStudentId();

    const generatedReferralCode = await generateUniqueReferralCode();

    const newUser = await prisma.user.create({
      data: {
        tenantId: selectedTenantId,
        email: normalizedEmail,
        passwordHash,
        role: Role.STUDENT,
        firstName: firstName.trim(),
        lastName: typeof lastName === 'string' ? lastName.trim() : '',
        emailVerified: false,
        emailVerifiedAt: null,
        studentProfile: {
          create: {
            studentIdNo: generatedStudentIdNo,
            referralCode: generatedReferralCode,
            gradeLevel: gradeLevel || 'Grade 10',
            section: section || null,
            phoneNumber: typeof phoneNumber === 'string' && phoneNumber.trim() ? phoneNumber.trim() : null,
            gender: typeof gender === 'string' && gender.trim() ? gender.trim() : null,
            medium: typeof medium === 'string' && medium.trim() ? medium.trim() : null,
            district: typeof district === 'string' && district.trim() ? district.trim() : null,
            city:
              typeof city === 'string' && city.trim()
                ? city.trim()
                : typeof district === 'string' && district.trim()
                  ? district.trim()
                  : null,
          },
        },
      },
      include: {
        tenant: true,
        studentProfile: true,
      },
    });

    // Create pending referral attribution if a valid referral code was provided
if (typeof referralCode === 'string' && referralCode.trim() && newUser.studentProfile) {
  try {
    const referrer = await prisma.studentProfile.findUnique({
      where: { referralCode: referralCode.trim() },
      include: {
  user: {
    select: {
      id: true,
      email: true,
      tenantId: true,
    },
  },
},
    });

    const settings = await prisma.referralSettings.findUnique({
      where: { tenantId: selectedTenantId },
    });

    const referralEnabled = settings?.referralProgramEnabled ?? true;

    if (
      referralEnabled &&
      referrer &&
      referrer.userId !== newUser.id &&
      referrer.user.email.toLowerCase() !== normalizedEmail &&
      referrer.user.tenantId === selectedTenantId
    ) {
      await prisma.studentReferral.create({
        data: {
          tenantId: selectedTenantId,
          referrerStudentId: referrer.id,
          referredStudentId: newUser.studentProfile.id,
          referralCode: referralCode.trim(),
          status: 'PENDING',
        },
      });
    }
  } catch (referralError) {
    // Referral attribution must not block student registration
    console.error('Referral attribution skipped:', referralError);
  }
}

    const { rawToken } = await createEmailVerificationToken(newUser.id);
    const verificationUrl = buildEmailVerificationUrl(rawToken);
    const emailDelivery = await sendEmailVerificationLink({
      to: newUser.email,
      name: newUser.firstName,
      verificationUrl,
      role: newUser.role,
    });

    res.status(201).json({
      success: true,
      requiresEmailVerification: true,
      email: newUser.email,
      emailDeliveryStatus: emailDelivery.success ? (emailDelivery.simulated ? 'simulated' : 'sent') : 'pending',
      message: !emailDelivery.success
        ? 'Student registration is saved, but verification email delivery is pending. Request a new verification email after mail service is available.'
        : emailDelivery.simulated
          ? 'Student registration is saved. Email delivery is simulated in this environment; configure mail to receive the verification link.'
          : 'Student registered successfully. Please check your email for a verification link to activate your account.',
      user: sanitizeUser(newUser),
    });
  } catch (error: any) {
    console.error('Register student error:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

export const registerTutor = async (req: Request, res: Response): Promise<void> => {
  try {
    const { firstName, lastName, email, password, phoneNumber, specialization, employeeNo, tenantId } = req.body;

    if (!email || !password || !firstName) {
      res.status(400).json({ success: false, message: 'Missing required tutor fields' });
      return;
    }
    const passwordError = validatePassword(password);
    if (passwordError) {
      res.status(400).json({ success: false, code: 'INVALID_PASSWORD', message: passwordError });
      return;
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    if (!isValidEmail(normalizedEmail)) {
      res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
      return;
    }

    const existingUser = await prisma.user.findFirst({
      where: { email: { equals: normalizedEmail, mode: 'insensitive' } },
    });
    if (existingUser) {
      res.status(409).json({
        success: false,
        requiresEmailVerification: !existingUser.emailVerified,
        message: existingUser.emailVerified
          ? 'Email already registered.'
          : 'This email is already registered and awaiting verification. Please check your email or resend the verification link.',
      });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const fullTutorName = `${firstName} ${lastName || ''}`.trim();
    const baseSlug =
      fullTutorName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'tutor';

    const newUser = await prisma.$transaction(async (tx) => {
      // Re-check inside transaction to avoid race conditions
      const userInTx = await tx.user.findFirst({
        where: { email: { equals: normalizedEmail, mode: 'insensitive' } },
      });
      if (userInTx) {
        const err: any = new Error('Email already registered.');
        err.statusCode = 409;
        throw err;
      }

      let selectedTenantId = tenantId;
      if (!selectedTenantId) {
        let candidateSlug = baseSlug;
        const existingSlug = await tx.tenant.findUnique({ where: { slug: candidateSlug } });
        if (existingSlug) {
          candidateSlug = `${baseSlug}-${Math.floor(1000 + Math.random() * 9000)}`;
        }

        const createdStudioTenant = await tx.tenant.create({
          data: {
            name: fullTutorName,
            slug: candidateSlug,
            domain: `${candidateSlug}.newtoz.com`,
            plan: 'PRO',
            status: 'ACTIVE',
            settings: {
              adminName: fullTutorName,
              adminEmail: normalizedEmail,
              contactPhone: typeof phoneNumber === 'string' ? phoneNumber.trim() : '',
              type: 'individual_teacher',
              tagline: `${specialization || 'Science & Mathematics'} Educator Studio`,
              subjects: [specialization || 'Science & Mathematics'],
            },
          },
        });
        selectedTenantId = createdStudioTenant.id;
      }

      if (!selectedTenantId) {
        const err: any = new Error('No valid tenant found to register teacher.');
        err.statusCode = 400;
        throw err;
      }

      const tenantCheck = await validateTenantStatus(selectedTenantId, tx);
      if (!tenantCheck.valid) {
        const err: any = new Error(tenantCheck.message || 'Registration is unavailable for this organization.');
        err.statusCode = 403;
        throw err;
      }

      const generatedEmployeeNo = employeeNo || 'FAC-' + Math.floor(1000 + Math.random() * 9000);

      return tx.user.create({
        data: {
          tenantId: selectedTenantId,
          email: normalizedEmail,
          passwordHash,
          role: Role.TEACHER,
          firstName: String(firstName).trim(),
          lastName: typeof lastName === 'string' ? lastName.trim() : '',
          emailVerified: false,
          emailVerifiedAt: null,
          teacherProfile: {
            create: {
              specialization: specialization || 'General Science',
              employeeNo: generatedEmployeeNo,
            },
          },
        },
        include: {
          tenant: true,
          teacherProfile: true,
        },
      });
    });

    const { rawToken } = await createEmailVerificationToken(newUser.id);
    const verificationUrl = buildEmailVerificationUrl(rawToken);
    const emailDelivery = await sendEmailVerificationLink({
      to: newUser.email,
      name: newUser.firstName,
      verificationUrl,
      role: newUser.role,
    });

    res.status(201).json({
      success: true,
      requiresEmailVerification: true,
      email: newUser.email,
      emailDeliveryStatus: emailDelivery.success ? (emailDelivery.simulated ? 'simulated' : 'sent') : 'pending',
      message: !emailDelivery.success
        ? 'Tutor registration is saved, but verification email delivery is pending. Request a new verification email after mail service is available.'
        : emailDelivery.simulated
          ? 'Tutor registration is saved. Email delivery is simulated in this environment; configure mail to receive the verification link.'
          : 'Tutor registered successfully. Please check your email for a verification link to activate your account.',
      user: sanitizeUser(newUser),
    });
  } catch (error: any) {
    console.error('Register tutor error:', error);
    if (error.statusCode === 409 || error.code === 'P2002') {
      res.status(409).json({ success: false, message: 'Email already registered.' });
      return;
    }
    if (error.statusCode === 403) {
      res.status(403).json({ success: false, message: error.message });
      return;
    }
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

export const registerParent = async (req: Request, res: Response): Promise<void> => {
  try {
    const { firstName, lastName, email, password, phoneNumber, childStudentId, tenantId } = req.body;

    if (!email || !password || !firstName) {
      res.status(400).json({ success: false, message: 'Missing required parent fields' });
      return;
    }
    const passwordError = validatePassword(password);
    if (passwordError) {
      res.status(400).json({ success: false, code: 'INVALID_PASSWORD', message: passwordError });
      return;
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    if (!isValidEmail(normalizedEmail)) {
      res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
      return;
    }

    const existingUser = await prisma.user.findFirst({
      where: { email: { equals: normalizedEmail, mode: 'insensitive' } },
    });
    if (existingUser) {
      res.status(409).json({
        success: false,
        requiresEmailVerification: !existingUser.emailVerified,
        message: existingUser.emailVerified
          ? 'Email already registered.'
          : 'This email is already registered and awaiting verification. Please check your email or resend the verification link.',
      });
      return;
    }

    let selectedTenantId = tenantId;
    if (!selectedTenantId) {
      const defaultTenant = await prisma.tenant.findFirst({
        where: {
          deletedAt: null,
          status: { notIn: ['SUSPENDED', 'INACTIVE'] },
        },
      });
      selectedTenantId = defaultTenant?.id;
    }

    if (!selectedTenantId) {
      res.status(400).json({
        success: false,
        message: 'No valid tenant found to register parent.',
      });
      return;
    }

    const tenantCheck = await validateTenantStatus(selectedTenantId);
    if (!tenantCheck.valid) {
      res.status(403).json({
        success: false,
        message: tenantCheck.message || 'Registration is unavailable for this organization.',
      });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 12);

    // Atomic transaction for parent registration and optional child student link
    const newUser = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          tenantId: selectedTenantId!,
          email: normalizedEmail,
          passwordHash,
          role: Role.PARENT,
          firstName: String(firstName).trim(),
          lastName: typeof lastName === 'string' ? lastName.trim() : '',
          emailVerified: false,
          emailVerifiedAt: null,
          parentProfile: {
            create: {
              phoneNumber: phoneNumber || null,
            },
          },
        },
        include: {
          tenant: true,
          parentProfile: true,
        },
      });

      if (user.parentProfile && typeof childStudentId === 'string' && childStudentId.trim()) {
        const cleanRef = childStudentId.trim();
        const digitsOnly = cleanRef.replace(/\D/g, '');
        const matchedStudent = await tx.studentProfile.findFirst({
          where: {
            user: { tenantId: selectedTenantId! },
            OR: [
              { studentIdNo: { equals: cleanRef, mode: 'insensitive' } },
              ...(digitsOnly.length >= 7
                ? [
                    { phoneNumber: { contains: digitsOnly.slice(-9) } },
                    { phoneNumber: { equals: cleanRef } },
                  ]
                : []),
              { user: { email: { equals: cleanRef, mode: 'insensitive' } } },
            ],
          },
          select: { id: true, guardianId: true, user: { select: { tenantId: true } } },
        });

        if (matchedStudent && matchedStudent.user.tenantId === selectedTenantId && !matchedStudent.guardianId) {
          const existingRequest = await tx.parentStudentLinkRequest.findFirst({
            where: {
              parentId: user.parentProfile.id,
              studentId: matchedStudent.id,
              tenantId: selectedTenantId!,
              status: { in: ['PENDING', 'ACCEPTED'] },
            },
          });
          if (!existingRequest) {
            await tx.parentStudentLinkRequest.create({
              data: {
                tenantId: selectedTenantId!,
                parentId: user.parentProfile.id,
                studentId: matchedStudent.id,
                status: 'PENDING',
              },
            });
          }
        }
      }

      return user;
    });

    const { rawToken } = await createEmailVerificationToken(newUser.id);
    const verificationUrl = buildEmailVerificationUrl(rawToken);
    const emailDelivery = await sendEmailVerificationLink({
      to: newUser.email,
      name: newUser.firstName,
      verificationUrl,
      role: newUser.role,
    });

    res.status(201).json({
      success: true,
      requiresEmailVerification: true,
      email: newUser.email,
      emailDeliveryStatus: emailDelivery.success ? (emailDelivery.simulated ? 'simulated' : 'sent') : 'pending',
      message: !emailDelivery.success
        ? 'Parent registration is saved, but verification email delivery is pending. Request a new verification email after mail service is available.'
        : emailDelivery.simulated
          ? 'Parent registration is saved. Email delivery is simulated in this environment; configure mail to receive the verification link.'
          : 'Parent registered successfully. Please check your email for a verification link to activate your account.',
      user: sanitizeUser(newUser),
    });
  } catch (error: any) {
    console.error('Register parent error:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

