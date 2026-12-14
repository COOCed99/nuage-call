import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

interface EmailConfig {
  host: string;
  port: number;
  secure: boolean;
  auth?: {
    user: string;
    pass: string;
  };
  from: {
    name: string;
    email: string;
  };
}

class EmailService {
  private transporter: Transporter | null = null;
  private config: EmailConfig | null = null;
  private isConfigured = false;

  constructor() {
    this.initializeTransporter();
  }

  private initializeTransporter() {
    // Check if SMTP is configured
    const host = process.env.SMTP_HOST;
    const port = process.env.SMTP_PORT;
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;
    const fromName = process.env.SMTP_FROM_NAME || 'Nuage Call';
    const fromEmail = process.env.SMTP_FROM_EMAIL || user;

    if (!host || !port || !fromEmail) {
      console.warn('⚠️  Email service not configured. Set SMTP_HOST, SMTP_PORT, and SMTP_FROM_EMAIL environment variables to enable email notifications.');
      this.isConfigured = false;
      return;
    }

    // Support both authenticated SMTP and unauthenticated SMTP relay (like smtp-relay.gmail.com)
    const useAuth = user && pass;
    
    this.config = {
      host,
      port: parseInt(port),
      secure: port === '465',
      auth: useAuth ? { user, pass } : undefined,
      from: { name: fromName, email: fromEmail }
    };

    // For Google SMTP relay (smtp-relay.gmail.com), no auth needed - uses IP allowlist
    // For regular Gmail (smtp.gmail.com), use service: 'gmail' with app password
    const isGmailRelay = host.includes('smtp-relay.gmail.com');
    const isGmail = host.includes('smtp.gmail.com');
    
    if (isGmailRelay) {
      // SMTP relay - no auth, uses IP allowlist
      this.transporter = nodemailer.createTransport({
        host: this.config.host,
        port: this.config.port,
        secure: false,
        tls: { rejectUnauthorized: false },
      });
    } else if (isGmail && useAuth) {
      // Regular Gmail with app password
      this.transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: this.config.auth,
      });
    } else {
      // Generic SMTP
      this.transporter = nodemailer.createTransport({
        host: this.config.host,
        port: this.config.port,
        secure: this.config.secure,
        ...(useAuth && { auth: this.config.auth }),
      });
    }

    this.isConfigured = true;
    console.log(`✅ Email service configured: ${this.config.from.name} <${this.config.from.email}>`);
  }

  async sendVerificationEmail(to: string, token: string, baseUrl: string) {
    if (!this.isConfigured || !this.transporter || !this.config) {
      console.log(`📧 [MOCK] Would send verification email to ${to}`);
      return { success: true, mocked: true };
    }

    const verifyUrl = `${baseUrl}/verify-email?token=${token}`;

    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>Verify Your Email</title>
        </head>
        <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
          <div style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); padding: 30px; text-align: center; border-radius: 10px 10px 0 0;">
            <h1 style="color: white; margin: 0; font-size: 28px;">Verify Your Email</h1>
          </div>
          <div style="background: #f9fafb; padding: 30px; border-radius: 0 0 10px 10px;">
            <p style="font-size: 16px; margin-bottom: 20px;">Welcome to Nuage Call! Please verify your email address to complete your registration.</p>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${verifyUrl}" style="background: #667eea; color: white; padding: 14px 32px; text-decoration: none; border-radius: 6px; font-weight: 600; display: inline-block; font-size: 16px;">Verify Email Address</a>
            </div>
            <p style="font-size: 14px; color: #6b7280; margin-top: 30px;">Or copy and paste this URL into your browser:</p>
            <p style="font-size: 13px; color: #9ca3af; word-break: break-all; background: white; padding: 12px; border-radius: 6px; border: 1px solid #e5e7eb;">${verifyUrl}</p>
            <p style="font-size: 14px; color: #6b7280; margin-top: 30px; padding-top: 20px; border-top: 1px solid #e5e7eb;">This link will expire in 24 hours. If you didn't create an account, you can safely ignore this email.</p>
          </div>
        </body>
      </html>
    `;

    const text = `
Welcome to Nuage Call!

Please verify your email address by visiting this URL:
${verifyUrl}

This link will expire in 24 hours.

If you didn't create an account, you can safely ignore this email.
    `;

    try {
      await this.transporter.sendMail({
        from: `"${this.config.from.name}" <${this.config.from.email}>`,
        to,
        subject: 'Verify Your Email - Nuage Call',
        text,
        html,
      });
      console.log(`✅ Verification email sent to ${to}`);
      return { success: true };
    } catch (error) {
      console.error('Failed to send verification email:', error);
      throw error;
    }
  }

  async sendEmail({ to, subject, html, text }: { to: string; subject: string; html: string; text?: string }) {
    if (!this.isConfigured || !this.transporter || !this.config) {
      console.log(`📧 [MOCK] Would send "${subject}" to ${to}`);
      return { success: true, mocked: true };
    }

    try {
      await this.transporter.sendMail({
        from: `"${this.config.from.name}" <${this.config.from.email}>`,
        to,
        subject,
        text: text ?? html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
        html,
      });
      console.log(`✅ Email "${subject}" sent to ${to}`);
      return { success: true };
    } catch (error) {
      console.error(`Failed to send email "${subject}":`, error);
      throw error;
    }
  }

  async sendPasswordResetEmail(to: string, token: string, baseUrl: string) {
    if (!this.isConfigured || !this.transporter || !this.config) {
      console.log(`📧 [MOCK] Would send password reset email to ${to}`);
      return { success: true, mocked: true };
    }

    const resetUrl = `${baseUrl}/reset-password?token=${token}`;

    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>Reset Your Password</title>
        </head>
        <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
          <div style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); padding: 30px; text-align: center; border-radius: 10px 10px 0 0;">
            <h1 style="color: white; margin: 0; font-size: 28px;">Reset Your Password</h1>
          </div>
          <div style="background: #f9fafb; padding: 30px; border-radius: 0 0 10px 10px;">
            <p style="font-size: 16px; margin-bottom: 20px;">We received a request to reset your password. Click the button below to create a new password.</p>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${resetUrl}" style="background: #667eea; color: white; padding: 14px 32px; text-decoration: none; border-radius: 6px; font-weight: 600; display: inline-block; font-size: 16px;">Reset Password</a>
            </div>
            <p style="font-size: 14px; color: #6b7280; margin-top: 30px;">Or copy and paste this URL into your browser:</p>
            <p style="font-size: 13px; color: #9ca3af; word-break: break-all; background: white; padding: 12px; border-radius: 6px; border: 1px solid #e5e7eb;">${resetUrl}</p>
            <p style="font-size: 14px; color: #6b7280; margin-top: 30px; padding-top: 20px; border-top: 1px solid #e5e7eb;">This link will expire in 1 hour. If you didn't request a password reset, you can safely ignore this email.</p>
          </div>
        </body>
      </html>
    `;

    const text = `
Reset Your Password

We received a request to reset your password. Visit this URL to create a new password:
${resetUrl}

This link will expire in 1 hour.

If you didn't request a password reset, you can safely ignore this email.
    `;

    try {
      await this.transporter.sendMail({
        from: `"${this.config.from.name}" <${this.config.from.email}>`,
        to,
        subject: 'Reset Your Password - Nuage Call',
        text,
        html,
      });
      console.log(`✅ Password reset email sent to ${to}`);
      return { success: true };
    } catch (error) {
      console.error('Failed to send password reset email:', error);
      throw error;
    }
  }

  async sendInviteApprovedEmail(to: string, organizationName: string, baseUrl: string) {
    if (!this.isConfigured || !this.transporter || !this.config) {
      console.log(`📧 [MOCK] Would send invite approval email to ${to} for org ${organizationName}`);
      return { success: true, mocked: true };
    }

    const loginUrl = `${baseUrl}/login`;

    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>Invite Request Approved</title>
        </head>
        <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
          <div style="background: linear-gradient(135deg, #10b981 0%, #059669 100%); padding: 30px; text-align: center; border-radius: 10px 10px 0 0;">
            <h1 style="color: white; margin: 0; font-size: 28px;">✓ Invite Approved!</h1>
          </div>
          <div style="background: #f9fafb; padding: 30px; border-radius: 0 0 10px 10px;">
            <p style="font-size: 16px; margin-bottom: 20px;">Great news! Your request to join <strong>${organizationName}</strong> has been approved.</p>
            <p style="font-size: 16px; margin-bottom: 20px;">You can now log in and start using Nuage Call.</p>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${loginUrl}" style="background: #10b981; color: white; padding: 14px 32px; text-decoration: none; border-radius: 6px; font-weight: 600; display: inline-block; font-size: 16px;">Log In Now</a>
            </div>
            <p style="font-size: 14px; color: #6b7280; margin-top: 30px; padding-top: 20px; border-top: 1px solid #e5e7eb;">Welcome to Nuage Call!</p>
          </div>
        </body>
      </html>
    `;

    const text = `
Invite Approved!

Great news! Your request to join ${organizationName} has been approved.

You can now log in and start using Nuage Call:
${loginUrl}

Welcome to Nuage Call!
    `;

    try {
      await this.transporter.sendMail({
        from: `"${this.config.from.name}" <${this.config.from.email}>`,
        to,
        subject: 'Invite Request Approved - Nuage Call',
        text,
        html,
      });
      console.log(`✅ Invite approval email sent to ${to}`);
      return { success: true };
    } catch (error) {
      console.error('Failed to send invite approval email:', error);
      throw error;
    }
  }

  async sendNewInviteNotificationEmail(to: string, userName: string, userEmail: string, organizationName: string, baseUrl: string) {
    if (!this.isConfigured || !this.transporter || !this.config) {
      console.log(`📧 [MOCK] Would send new invite notification to ${to} for user ${userName}`);
      return { success: true, mocked: true };
    }

    const adminUrl = `${baseUrl}/admin/invites`;

    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>New Invite Request</title>
        </head>
        <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
          <div style="background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%); padding: 30px; text-align: center; border-radius: 10px 10px 0 0;">
            <h1 style="color: white; margin: 0; font-size: 28px;">New Invite Request</h1>
          </div>
          <div style="background: #f9fafb; padding: 30px; border-radius: 0 0 10px 10px;">
            <p style="font-size: 16px; margin-bottom: 20px;">A new user has requested to join <strong>${organizationName}</strong> and needs your approval.</p>
            <div style="background: white; padding: 20px; border-radius: 8px; border: 1px solid #e5e7eb; margin: 20px 0;">
              <p style="margin: 8px 0;"><strong>Name:</strong> ${userName}</p>
              <p style="margin: 8px 0;"><strong>Email:</strong> ${userEmail}</p>
            </div>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${adminUrl}" style="background: #f59e0b; color: white; padding: 14px 32px; text-decoration: none; border-radius: 6px; font-weight: 600; display: inline-block; font-size: 16px;">Review Invite</a>
            </div>
            <p style="font-size: 14px; color: #6b7280; margin-top: 30px; padding-top: 20px; border-top: 1px solid #e5e7eb;">Log in to your admin dashboard to approve or deny this request.</p>
          </div>
        </body>
      </html>
    `;

    const text = `
New Invite Request

A new user has requested to join ${organizationName} and needs your approval.

Name: ${userName}
Email: ${userEmail}

Review this invite:
${adminUrl}

Log in to your admin dashboard to approve or deny this request.
    `;

    try {
      await this.transporter.sendMail({
        from: `"${this.config.from.name}" <${this.config.from.email}>`,
        to,
        subject: `New Invite Request - ${organizationName}`,
        text,
        html,
      });
      console.log(`✅ New invite notification sent to ${to}`);
      return { success: true };
    } catch (error) {
      console.error('Failed to send new invite notification:', error);
      throw error;
    }
  }

  async sendOrganizationApprovalNotificationEmail(to: string, organizationName: string, ownerName: string, ownerEmail: string, baseUrl: string) {
    if (!this.isConfigured || !this.transporter || !this.config) {
      console.log(`📧 [MOCK] Would send org approval notification to ${to} for org ${organizationName}`);
      return { success: true, mocked: true };
    }

    const adminUrl = `${baseUrl}/admin/organizations`;

    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>New Organization Pending Approval</title>
        </head>
        <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
          <div style="background: linear-gradient(135deg, #8b5cf6 0%, #7c3aed 100%); padding: 30px; text-align: center; border-radius: 10px 10px 0 0;">
            <h1 style="color: white; margin: 0; font-size: 28px;">New Organization</h1>
          </div>
          <div style="background: #f9fafb; padding: 30px; border-radius: 0 0 10px 10px;">
            <p style="font-size: 16px; margin-bottom: 20px;">A new organization has been created and needs platform admin approval.</p>
            <div style="background: white; padding: 20px; border-radius: 8px; border: 1px solid #e5e7eb; margin: 20px 0;">
              <p style="margin: 8px 0;"><strong>Organization:</strong> ${organizationName}</p>
              <p style="margin: 8px 0;"><strong>Owner:</strong> ${ownerName}</p>
              <p style="margin: 8px 0;"><strong>Email:</strong> ${ownerEmail}</p>
            </div>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${adminUrl}" style="background: #8b5cf6; color: white; padding: 14px 32px; text-decoration: none; border-radius: 6px; font-weight: 600; display: inline-block; font-size: 16px;">Review Organization</a>
            </div>
            <p style="font-size: 14px; color: #6b7280; margin-top: 30px; padding-top: 20px; border-top: 1px solid #e5e7eb;">Log in to your platform admin dashboard to approve or deny this organization.</p>
          </div>
        </body>
      </html>
    `;

    const text = `
New Organization Pending Approval

A new organization has been created and needs platform admin approval.

Organization: ${organizationName}
Owner: ${ownerName}
Email: ${ownerEmail}

Review this organization:
${adminUrl}

Log in to your platform admin dashboard to approve or deny this organization.
    `;

    try {
      await this.transporter.sendMail({
        from: `"${this.config.from.name}" <${this.config.from.email}>`,
        to,
        subject: 'New Organization Pending Approval - Nuage Call',
        text,
        html,
      });
      console.log(`✅ Organization approval notification sent to ${to}`);
      return { success: true };
    } catch (error) {
      console.error('Failed to send organization approval notification:', error);
      throw error;
    }
  }

  async sendOrganizationApprovedEmail(to: string, organizationName: string, baseUrl: string) {
    if (!this.isConfigured || !this.transporter || !this.config) {
      console.log(`📧 [MOCK] Would send org approved email to ${to} for org ${organizationName}`);
      return { success: true, mocked: true };
    }

    const loginUrl = `${baseUrl}/login`;

    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>Organization Approved</title>
        </head>
        <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
          <div style="background: linear-gradient(135deg, #10b981 0%, #059669 100%); padding: 30px; text-align: center; border-radius: 10px 10px 0 0;">
            <h1 style="color: white; margin: 0; font-size: 28px;">✓ Organization Approved!</h1>
          </div>
          <div style="background: #f9fafb; padding: 30px; border-radius: 0 0 10px 10px;">
            <p style="font-size: 16px; margin-bottom: 20px;">Congratulations! Your organization <strong>${organizationName}</strong> has been approved by our platform admin.</p>
            <p style="font-size: 16px; margin-bottom: 20px;">You can now log in and start using Nuage Call.</p>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${loginUrl}" style="background: #10b981; color: white; padding: 14px 32px; text-decoration: none; border-radius: 6px; font-weight: 600; display: inline-block; font-size: 16px;">Log In Now</a>
            </div>
            <p style="font-size: 14px; color: #6b7280; margin-top: 30px; padding-top: 20px; border-top: 1px solid #e5e7eb;">Welcome to Nuage Call!</p>
          </div>
        </body>
      </html>
    `;

    const text = `
Organization Approved!

Congratulations! Your organization ${organizationName} has been approved by our platform admin.

You can now log in and start using Nuage Call:
${loginUrl}

Welcome to Nuage Call!
    `;

    try {
      await this.transporter.sendMail({
        from: `"${this.config.from.name}" <${this.config.from.email}>`,
        to,
        subject: 'Organization Approved - Nuage Call',
        text,
        html,
      });
      console.log(`✅ Organization approval email sent to ${to}`);
      return { success: true };
    } catch (error) {
      console.error('Failed to send organization approval email:', error);
      throw error;
    }
  }
}

export const emailService = new EmailService();
